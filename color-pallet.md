# DhaanyaOS Color Palette (`color-pallet.md`)

A unified Light & Dark Mode design and **condition-aware data-visualization palette** inspired directly by the official DhaanyaOS logo ([dhaanyaos-logo.png](./apps/web/public/brand/dhaanyaos-logo.png)).

---

## 1. Core Brand Colors (Extracted from DhaanyaOS Logo)

| Token | Role in Logo | Light Mode Hex | Dark Mode Hex | Usage in App |
| :--- | :--- | :---: | :---: | :--- |
| **Growth Navy** | Arrow shaft base & outer arc | `#15548A` | `#38BDF8` | Primary buttons, active navigation, headings/accents |
| **Deep Arrow Shadow** | Arrowhead shaded facet & base stroke | `#0E3B63` | `#0EA5E9` | Hover/pressed states, gradient depth stop |
| **Cerulean Wave** | Rising pulse line & upper arrow edge | `#258DB1` | `#22D3EE` | Secondary buttons, focus rings, pulse wave accents |
| **Grain Gold** | Upper wheat kernels & top arc | `#F4B51B` | `#FACC15` | Section accent bars, empty-space indicators, gold stops |
| **Harvest Amber** | Mid wheat kernel shading | `#D98218` | `#FBBF24` | Warm amber gradient stop & warning accents |
| **Burnt Terracotta** | Lower wheat kernel warm shadow | `#C85A17` | `#FB923C` | Early/warm-stock gradient start & warm badges |
| **Sage Arc Teal** | Right-arc gradient bridging cyan & gold | `#3B9A9C` | `#2DD4BF` | Mid-band gradient bridge between gold and cyan |

---

## 2. Condition-Based Stock Level Gradients (Graphs & Capacity Charts)

All stock graphs (bar charts in **Commodity Stock & Distribution** and capacity arcs in **Warehouse Stock Donuts**) assign colors semantically by stock fill / share percentage:
- **Red** signals **Low Stock** (`< 25%`) requiring replenishment attention.
- **Three progressive DhaanyaOS Logo Gradients** cover the **in-between range (`25% – < 95%`)**, transitioning naturally through the logo's warm wheat (`Terracotta → Amber → Gold`), right-arc (`Gold → Sage Teal → Cerulean`), and upward growth arrow (`Growth Navy → Cobalt → Cerulean`).
- **Green** signals **Full or More-Than-Full Stock** (`>= 95%`, including `100%` and `> 100%` over-capacity).

| Condition Band | Stock Level Range | Visual Theme / Logo Inspiration | Light Mode Gradient (`90deg`) | Dark Mode Gradient (`90deg`) | Accent Hex (Light / Dark) |
| :--- | :---: | :--- | :--- | :--- | :---: |
| **Low Stock** | `0% – < 25%` | **Semantic Crimson** (Alert / Low) | `#DC2626 → #BE123C` | `#F87171 → #FB7185` | `#DC2626` / `#FB7185` |
| **Building Stock** | `25% – < 50%` | **Logo Wheat Kernels** (`Terracotta → Amber → Gold`) | `#C85A17 → #E59819 → #F4B51B` | `#FB923C → #FBBF24 → #FACC15` | `#D98218` / `#FBBF24` |
| **Steady Mid Stock** | `50% – < 75%` | **Logo Arc Bridge** (`Grain Gold → Sage Teal → Cerulean`) | `#F4B51B → #3B9A9C → #258DB1` | `#FACC15 → #2DD4BF → #22D3EE` | `#258DB1` / `#22D3EE` |
| **High Stock** | `75% – < 95%` | **Logo Growth Arrow** (`Deep Navy → Growth Navy → Cerulean`) | `#0E3B63 → #15548A → #258DB1` | `#258DB1 → #38BDF8 → #60A5FA` | `#15548A` / `#38BDF8` |
| **Full / Over-Full** | `>= 95%` *(incl. >100%)* | **Semantic Mandi Green** (Full Capacity) | `#15803D → #16A34A → #22C55E` | `#22C55E → #4ADE80` | `#15803D` / `#4ADE80` |

### Soft Tint / Highlight Rings (Selected Card Borders & Pills)
- **Low (`<25%`):** `rgba(220, 38, 38, 0.12)` (Light) / `rgba(248, 113, 113, 0.16)` (Dark)
- **Building (`25–49%`):** `rgba(217, 130, 24, 0.14)` (Light) / `rgba(251, 191, 36, 0.16)` (Dark)
- **Steady (`50–74%`):** `rgba(37, 141, 177, 0.13)` (Light) / `rgba(34, 211, 238, 0.16)` (Dark)
- **High (`75–94%`):** `rgba(21, 84, 138, 0.12)` (Light) / `rgba(56, 189, 248, 0.16)` (Dark)
- **Full (`>=95%`):** `rgba(21, 128, 61, 0.12)` (Light) / `rgba(74, 222, 128, 0.16)` (Dark)

---

## 3. UI Surfaces, Typography & Borders

Defined in [apps/web/src/index.css](./apps/web/src/index.css):

| Token | CSS Variable | Light Mode | Dark Mode |
| :--- | :--- | :---: | :---: |
| **App Background** | `--brand-bg` | `#F7F8F7` | `#111827` |
| **Card / Panel Surface** | `--brand-surface` | `#FFFFFF` | `#1F2937` |
| **Secondary / Inset Surface** | `--brand-secondary-bg` | `#F7F8F7` | `#182334` |
| **Primary Text** | `--brand-text` | `#202B36` | `#F3F4F6` |
| **Muted / Secondary Text** | `--brand-muted` | `#64748B` | `#AAB5C2` |
| **Borders & Dividers** | `--brand-border` | `#E5E9EF` | `#374151` |
| **Shimmer Base / Sweep** | `.dhaanya-shimmer` | `#E7EDF4` + Cyan/White | `#263244` + Sky/Gold |

---

## 4. Semantic Status Palette

| Status | Light Mode (Text / BG / Border) | Dark Mode (Text / BG / Border) | Usage |
| :--- | :--- | :--- | :--- |
| **Success / Approved / Active** | `#047857` / `#ECFDF5` / `#A7F3D0` | `#6EE7B7` / `rgba(6, 78, 59, 0.4)` / `#065F46` | Approved stock, active warehouses/staff |
| **Pending / Warning** | `#92400E` / `#FFFBEB` / `#FDE68A` | `#FDE68A` / `rgba(120, 53, 15, 0.4)` / `#92400E` | Pending approvals, partial warnings, offline status |
| **Danger / Rejected** | `#B91C1C` / `#FEF2F2` / `#FECACA` | `#FCA5A5` / `rgba(127, 29, 29, 0.4)` / `#991B1B` | Rejected submissions, validation/API errors |
| **Info / System Online** | `#15548A` / `rgba(21, 84, 138, 0.08)` | `#38BDF8` / `rgba(37, 141, 177, 0.15)` | Backend online pill, scope banners |

---

## 5. Implementation Reference

- Programmatic palette constants and condition helpers live in [apps/web/src/lib/colorPalette.ts](./apps/web/src/lib/colorPalette.ts):
  - `DHAANYA_LOGO_COLORS`
  - `STOCK_LEVEL_BANDS`
  - `getStockLevelBand(percentage)`
  - `getStockLevelColors(percentage, isDark)`
