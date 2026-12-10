import crypto from 'node:crypto';
import http from 'node:http';
import assert from 'node:assert/strict';
import { describe, it, before, after } from 'node:test';
import 'dotenv/config';
import { app } from '../src/app.js';
import { supabase, supabaseAdmin } from '../src/lib/supabase.js';

interface TestUser {
  id: string;
  email: string;
  token: string;
}

let server: http.Server;
let baseUrl = '';

const createdUserIds: string[] = [];
const createdBusinessIds: string[] = [];

let ownerA: TestUser;
let adminA: TestUser;
let empA: TestUser;
let ownerB: TestUser;

let bizAId = '';
let bizBId = '';

let whActiveAssignedId = '';
let whActiveUnassignedId = '';
let whInactiveAssignedId = '';
let whBId = '';

async function createEphemeralUser(label: string): Promise<TestUser> {
  const unique = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const email = `test_${label}_${unique}@test.dhaanyaos.internal`;
  const password = crypto.randomBytes(16).toString('hex') + 'Aa1!';

  const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: `Test ${label}` },
  });

  if (createErr || !created?.user) {
    throw new Error(`Failed to create test user (${label}): ${createErr?.message}`);
  }

  createdUserIds.push(created.user.id);

  const { data: signedIn, error: signInErr } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (signInErr || !signedIn?.session?.access_token) {
    throw new Error(`Failed to sign in test user (${label}): ${signInErr?.message}`);
  }

  return {
    id: created.user.id,
    email,
    token: signedIn.session.access_token,
  };
}

async function apiRequest(
  method: string,
  path: string,
  token: string,
  body?: Record<string, unknown>
) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

describe('Commodity Catalogue, Warehouse Assignments & Unregistered Review Integration', () => {
  before(async () => {
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;

    // 1. Provision 4 ephemeral test users
    ownerA = await createEphemeralUser('owner_a');
    adminA = await createEphemeralUser('admin_a');
    empA = await createEphemeralUser('emp_a');
    ownerB = await createEphemeralUser('owner_b');

    // 2. Provision 2 ephemeral test businesses
    const suffix = crypto.randomBytes(3).toString('hex');
    const { data: bizA, error: bizAErr } = await supabaseAdmin
      .from('businesses')
      .insert({
        name: `__Test Mill A ${suffix}`,
        business_type: 'DAL_MILL',
        default_language: 'en',
      })
      .select('id')
      .single();
    if (bizAErr || !bizA) throw new Error(`Failed to create Test Biz A: ${bizAErr?.message}`);
    bizAId = bizA.id;
    createdBusinessIds.push(bizAId);

    const { data: bizB, error: bizBErr } = await supabaseAdmin
      .from('businesses')
      .insert({
        name: `__Test Mill B ${suffix}`,
        business_type: 'TRADING',
        default_language: 'en',
      })
      .select('id')
      .single();
    if (bizBErr || !bizB) throw new Error(`Failed to create Test Biz B: ${bizBErr?.message}`);
    bizBId = bizB.id;
    createdBusinessIds.push(bizBId);

    // 3. Create user_profiles and business_memberships
    await supabaseAdmin.from('user_profiles').upsert([
      { id: ownerA.id, full_name: 'Owner A' },
      { id: adminA.id, full_name: 'Admin A' },
      { id: empA.id, full_name: 'Employee A' },
      { id: ownerB.id, full_name: 'Owner B' },
    ]);

    const { error: memErr } = await supabaseAdmin.from('business_memberships').insert([
      { business_id: bizAId, user_id: ownerA.id, role: 'OWNER', status: 'ACTIVE' },
      { business_id: bizAId, user_id: adminA.id, role: 'ADMIN', status: 'ACTIVE' },
      {
        business_id: bizAId,
        user_id: empA.id,
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        employee_code: 'EMP-901',
      },
      { business_id: bizBId, user_id: ownerB.id, role: 'OWNER', status: 'ACTIVE' },
    ]);
    if (memErr) throw new Error(`Failed to create test memberships: ${memErr.message}`);

    // 4. Create test warehouses
    const { data: whRows, error: whErr } = await supabaseAdmin
      .from('warehouses')
      .insert([
        { business_id: bizAId, warehouse_code: 'WH-001', name: 'Test Active Assigned WH', status: 'ACTIVE' },
        { business_id: bizAId, warehouse_code: 'WH-002', name: 'Test Active Unassigned WH', status: 'ACTIVE' },
        { business_id: bizAId, warehouse_code: 'WH-003', name: 'Test Inactive Assigned WH', status: 'INACTIVE' },
        { business_id: bizBId, warehouse_code: 'WH-001', name: 'Test Biz B WH', status: 'ACTIVE' },
      ])
      .select('id, business_id, warehouse_code');
    if (whErr || !whRows) throw new Error(`Failed to create test warehouses: ${whErr?.message}`);

    whActiveAssignedId = whRows.find((w) => w.business_id === bizAId && w.warehouse_code === 'WH-001')!.id;
    whActiveUnassignedId = whRows.find((w) => w.business_id === bizAId && w.warehouse_code === 'WH-002')!.id;
    whInactiveAssignedId = whRows.find((w) => w.business_id === bizAId && w.warehouse_code === 'WH-003')!.id;
    whBId = whRows.find((w) => w.business_id === bizBId && w.warehouse_code === 'WH-001')!.id;

    // 5. Assign empA to whActiveAssigned and whInactiveAssigned (NOT whActiveUnassigned)
    const { error: waErr } = await supabaseAdmin.from('warehouse_assignments').insert([
      {
        business_id: bizAId,
        user_id: empA.id,
        warehouse_id: whActiveAssignedId,
        status: 'ACTIVE',
        assigned_by: ownerA.id,
      },
      {
        business_id: bizAId,
        user_id: empA.id,
        warehouse_id: whInactiveAssignedId,
        status: 'ACTIVE',
        assigned_by: ownerA.id,
      },
    ]);
    if (waErr) throw new Error(`Failed to create warehouse assignments: ${waErr.message}`);
  });

  after(async () => {
    // Clean up ONLY ephemeral test businesses and users
    for (const bId of createdBusinessIds) {
      await supabaseAdmin.from('unregistered_commodities').delete().eq('business_id', bId);
      await supabaseAdmin.from('warehouse_commodities').delete().eq('business_id', bId);
      await supabaseAdmin.from('warehouse_assignments').delete().eq('business_id', bId);
      await supabaseAdmin.from('business_commodities').delete().eq('business_id', bId);
      await supabaseAdmin.from('warehouses').delete().eq('business_id', bId);
      await supabaseAdmin.from('business_memberships').delete().eq('business_id', bId);
      await supabaseAdmin.from('businesses').delete().eq('id', bId);
    }

    for (const uId of createdUserIds) {
      await supabaseAdmin.from('user_profiles').delete().eq('id', uId);
      await supabaseAdmin.auth.admin.deleteUser(uId).catch(() => {});
    }

    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  let toorDalId = '';
  let chanaDalId = '';

  it('OWNER creates, searches, renames, deactivates/reactivates commodities and rejects case-insensitive duplicates', async () => {
    // Create
    const c1 = await apiRequest('POST', '/api/commodities', ownerA.token, { name: '  Toor Dal  ' });
    assert.equal(c1.status, 201);
    assert.equal(c1.json.data.commodity.name, 'Toor Dal');
    assert.equal(c1.json.data.commodity.isActive, true);
    toorDalId = c1.json.data.commodity.id;

    // Duplicate (case-insensitive)
    const dup = await apiRequest('POST', '/api/commodities', ownerA.token, { name: 'toor dal' });
    assert.equal(dup.status, 409);

    // Search & escaping
    const list = await apiRequest('GET', '/api/commodities?search=toor', ownerA.token);
    assert.equal(list.status, 200);
    assert.equal(list.json.data.commodities.length, 1);

    const escapedSearch = await apiRequest('GET', '/api/commodities?search=%25_\\', ownerA.token);
    assert.equal(escapedSearch.status, 200);
    assert.equal(escapedSearch.json.data.commodities.length, 0);

    // Rename
    const renamed = await apiRequest('PATCH', `/api/commodities/${toorDalId}`, ownerA.token, {
      name: 'Toor Dal Premium',
    });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.json.data.commodity.name, 'Toor Dal Premium');

    // Deactivate & verify inactive cannot be assigned
    const deact = await apiRequest('PATCH', `/api/commodities/${toorDalId}`, ownerA.token, {
      isActive: false,
    });
    assert.equal(deact.status, 200);
    assert.equal(deact.json.data.commodity.isActive, false);

    const assignInactive = await apiRequest(
      'POST',
      `/api/warehouses/${whActiveAssignedId}/commodities`,
      ownerA.token,
      { commodityIds: [toorDalId] }
    );
    assert.equal(assignInactive.status, 400);

    // Reactivate
    const react = await apiRequest('PATCH', `/api/commodities/${toorDalId}`, ownerA.token, {
      isActive: true,
    });
    assert.equal(react.status, 200);
    assert.equal(react.json.data.commodity.isActive, true);
  });

  it('ADMIN creates commodity and assigns commodities to warehouse without duplicates', async () => {
    const c2 = await apiRequest('POST', '/api/commodities', adminA.token, { name: 'Chana Dal' });
    assert.equal(c2.status, 201);
    chanaDalId = c2.json.data.commodity.id;

    // Owner assigns Toor Dal
    const a1 = await apiRequest(
      'POST',
      `/api/warehouses/${whActiveAssignedId}/commodities`,
      ownerA.token,
      { commodityIds: [toorDalId] }
    );
    assert.equal(a1.status, 201);

    // Admin assigns Toor Dal (already exists) + Chana Dal (new) -> preserves existing, no duplicates
    const a2 = await apiRequest(
      'POST',
      `/api/warehouses/${whActiveAssignedId}/commodities`,
      adminA.token,
      { commodityIds: [toorDalId, chanaDalId] }
    );
    assert.equal(a2.status, 201);
    assert.deepEqual(a2.json.data.addedCommodityIds, [chanaDalId]);
    assert.deepEqual(a2.json.data.skippedExistingIds, [toorDalId]);

    // Verify DB count for whActiveAssignedId
    const { data: wcRows } = await supabaseAdmin
      .from('warehouse_commodities')
      .select('commodity_id')
      .eq('business_id', bizAId)
      .eq('warehouse_id', whActiveAssignedId);
    assert.equal(wcRows?.length, 2);

    // Owner removes Toor Dal assignment
    const del = await apiRequest(
      'DELETE',
      `/api/warehouses/${whActiveAssignedId}/commodities/${toorDalId}`,
      ownerA.token
    );
    assert.equal(del.status, 200);

    const { data: wcAfterDel } = await supabaseAdmin
      .from('warehouse_commodities')
      .select('commodity_id')
      .eq('business_id', bizAId)
      .eq('warehouse_id', whActiveAssignedId);
    assert.equal(wcAfterDel?.length, 1);
    assert.equal(wcAfterDel?.[0].commodity_id, chanaDalId);
  });

  it('EMPLOYEE permissions: read-only catalogue, assigned active warehouse only, no write/review', async () => {
    // View active catalogue
    const cat = await apiRequest('GET', '/api/commodities?activeOnly=true', empA.token);
    assert.equal(cat.status, 200);
    assert.equal(cat.json.data.commodities.length, 2);

    // View assigned active warehouse commodities
    const whComm = await apiRequest(
      'GET',
      `/api/warehouses/${whActiveAssignedId}/commodities`,
      empA.token
    );
    assert.equal(whComm.status, 200);
    assert.equal(whComm.json.data.commodities.length, 1);
    assert.equal(whComm.json.data.commodities[0].name, 'Chana Dal');

    // Cannot view unassigned active warehouse
    const unauthWh = await apiRequest(
      'GET',
      `/api/warehouses/${whActiveUnassignedId}/commodities`,
      empA.token
    );
    assert.equal(unauthWh.status, 403);

    // Cannot view inactive assigned warehouse
    const inactWh = await apiRequest(
      'GET',
      `/api/warehouses/${whInactiveAssignedId}/commodities`,
      empA.token
    );
    assert.equal(inactWh.status, 403);

    // Cannot create or edit business commodities
    const createDenied = await apiRequest('POST', '/api/commodities', empA.token, {
      name: 'Blocked Grain',
    });
    assert.equal(createDenied.status, 403);

    const editDenied = await apiRequest('PATCH', `/api/commodities/${chanaDalId}`, empA.token, {
      name: 'Hacked',
    });
    assert.equal(editDenied.status, 403);

    // Cannot assign or remove warehouse commodities
    const assignDenied = await apiRequest(
      'POST',
      `/api/warehouses/${whActiveAssignedId}/commodities`,
      empA.token,
      { commodityIds: [toorDalId] }
    );
    assert.equal(assignDenied.status, 403);
  });

  it('Unregistered commodity submissions, cross-business isolation, and atomic review workflows', async () => {
    // 1. Employee submits for assigned active warehouse (even if attempting to spoof submittedBy)
    const sub1 = await apiRequest('POST', '/api/commodity-submissions', empA.token, {
      warehouseId: whActiveAssignedId,
      submittedName: 'Desi Chana',
      submittedBy: ownerA.id,
    });
    assert.equal(sub1.status, 201);
    assert.equal(sub1.json.data.submission.submittedBy, empA.id);
    const sub1Id = sub1.json.data.submission.id;

    // Employee cannot submit for unassigned or inactive warehouse
    const subUnassigned = await apiRequest('POST', '/api/commodity-submissions', empA.token, {
      warehouseId: whActiveUnassignedId,
      submittedName: 'Unassigned Grain',
    });
    assert.equal(subUnassigned.status, 403);

    const subInactive = await apiRequest('POST', '/api/commodity-submissions', empA.token, {
      warehouseId: whInactiveAssignedId,
      submittedName: 'Inactive Grain',
    });
    assert.equal(subInactive.status, 400);

    // Employee views own submissions
    const mine = await apiRequest('GET', '/api/commodity-submissions/mine', empA.token);
    assert.equal(mine.status, 200);
    assert.equal(mine.json.data.submissions.length, 1);

    // Employee cannot list all pending or review
    const empListAll = await apiRequest('GET', '/api/commodity-submissions', empA.token);
    assert.equal(empListAll.status, 403);

    const empReview = await apiRequest(
      'POST',
      `/api/commodity-submissions/${sub1Id}/review`,
      empA.token,
      { action: 'REJECT' }
    );
    assert.equal(empReview.status, 403);

    // Cross-business isolation (Owner B cannot access Biz A commodity, warehouse, or submission)
    const crossComm = await apiRequest('PATCH', `/api/commodities/${chanaDalId}`, ownerB.token, {
      name: 'Cross Hijack',
    });
    assert.equal(crossComm.status, 404);

    const crossWh = await apiRequest(
      'GET',
      `/api/warehouses/${whActiveAssignedId}/commodities`,
      ownerB.token
    );
    assert.equal(crossWh.status, 403);

    const crossReview = await apiRequest(
      'POST',
      `/api/commodity-submissions/${sub1Id}/review`,
      ownerB.token,
      { action: 'REJECT' }
    );
    assert.equal(crossReview.status, 404);

    // Owner A lists pending submissions
    const pendingList = await apiRequest('GET', '/api/commodity-submissions?status=PENDING', ownerA.token);
    assert.equal(pendingList.status, 200);
    assert.equal(pendingList.json.data.submissions.length, 1);

    // Review 1: MAP_EXISTING (Admin maps sub1 to Toor Dal)
    const mapRes = await apiRequest(
      'POST',
      `/api/commodity-submissions/${sub1Id}/review`,
      adminA.token,
      { action: 'MAP_EXISTING', commodityId: toorDalId, reviewNote: 'Mapped to Toor Dal' }
    );
    assert.equal(mapRes.status, 200);
    assert.equal(mapRes.json.data.submission.status, 'MAPPED');
    assert.equal(mapRes.json.data.submission.resolvedCommodityId, toorDalId);
    assert.equal(mapRes.json.data.submission.submittedName, 'Desi Chana');

    // Duplicate review attempt rejected
    const dupReview = await apiRequest(
      'POST',
      `/api/commodity-submissions/${sub1Id}/review`,
      ownerA.token,
      { action: 'REJECT' }
    );
    assert.equal(dupReview.status, 409);

    // Review 2: CREATE_AND_ASSIGN + duplicate name rollback check
    const sub2 = await apiRequest('POST', '/api/commodity-submissions', empA.token, {
      warehouseId: whActiveAssignedId,
      submittedName: 'Moong Dal',
    });
    assert.equal(sub2.status, 201);
    const sub2Id = sub2.json.data.submission.id;

    // Attempt CREATE_AND_ASSIGN with existing name ("Chana Dal") -> 409, sub2 remains PENDING
    const dupCreateReview = await apiRequest(
      'POST',
      `/api/commodity-submissions/${sub2Id}/review`,
      ownerA.token,
      { action: 'CREATE_AND_ASSIGN', newCommodityName: 'chana dal' }
    );
    assert.equal(dupCreateReview.status, 409);

    const { data: sub2PendingCheck } = await supabaseAdmin
      .from('unregistered_commodities')
      .select('status')
      .eq('id', sub2Id)
      .single();
    assert.equal(sub2PendingCheck?.status, 'PENDING');

    // Valid CREATE_AND_ASSIGN
    const createAssignRes = await apiRequest(
      'POST',
      `/api/commodity-submissions/${sub2Id}/review`,
      ownerA.token,
      { action: 'CREATE_AND_ASSIGN' }
    );
    assert.equal(createAssignRes.status, 200);
    assert.equal(createAssignRes.json.data.submission.status, 'MAPPED');
    assert.equal(createAssignRes.json.data.submission.resolvedCommodityName, 'Moong Dal');

    // Review 3: REJECT
    const sub3 = await apiRequest('POST', '/api/commodity-submissions', empA.token, {
      warehouseId: whActiveAssignedId,
      submittedName: 'Invalid Item X',
    });
    assert.equal(sub3.status, 201);
    const sub3Id = sub3.json.data.submission.id;

    const rejectRes = await apiRequest(
      'POST',
      `/api/commodity-submissions/${sub3Id}/review`,
      ownerA.token,
      { action: 'REJECT', reviewNote: 'Not a valid pulse' }
    );
    assert.equal(rejectRes.status, 200);
    assert.equal(rejectRes.json.data.submission.status, 'REJECTED');
    assert.equal(rejectRes.json.data.submission.resolvedCommodityId, null);
    assert.equal(rejectRes.json.data.submission.reviewNote, 'Not a valid pulse');

    // Review 4: Concurrent review race test (two simultaneous reviews on same submission)
    const sub4 = await apiRequest('POST', '/api/commodity-submissions', empA.token, {
      warehouseId: whActiveAssignedId,
      submittedName: 'Urad Dal',
    });
    assert.equal(sub4.status, 201);
    const sub4Id = sub4.json.data.submission.id;

    const [rA, rB] = await Promise.all([
      apiRequest('POST', `/api/commodity-submissions/${sub4Id}/review`, ownerA.token, {
        action: 'CREATE_AND_ASSIGN',
      }),
      apiRequest('POST', `/api/commodity-submissions/${sub4Id}/review`, adminA.token, {
        action: 'CREATE_AND_ASSIGN',
      }),
    ]);

    const statuses = [rA.status, rB.status].sort();
    assert.deepEqual(statuses, [200, 409]);

    const { data: uradRows } = await supabaseAdmin
      .from('business_commodities')
      .select('id')
      .eq('business_id', bizAId)
      .ilike('name', 'Urad Dal');
    assert.equal(uradRows?.length, 1);

    // Also verify Biz B warehouse is untouched
    const { data: whBRows } = await supabaseAdmin
      .from('warehouse_commodities')
      .select('id')
      .eq('business_id', bizBId)
      .eq('warehouse_id', whBId);
    assert.equal(whBRows?.length, 0);
  });
});
