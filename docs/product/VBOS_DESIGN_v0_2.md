---
name: VBOS Design System
version: 0.2
status: PROTOTYPE_VALIDATED_DRAFT
date: 2026-09-23
workflow_mode: ECOSYSTEM_PLANNING
test_level: STATIC_ONLY
runtime_authority: GitHub main
runtime_baseline_sha: 34cd77e0c02e22f34f2991b8393c795a3f3bc059
purpose: >
  Prototype-validated design contract for VBOS UI/UX v2. This document defines
  how VBOS should look, feel, navigate, and behave without replacing existing
  canonical data, services, business rules, or legacy runtime contracts.
  v0.2 incorporates the strongest patterns observed in two independent
  Object Workspace prototypes produced from v0.1.
---

# VBOS_DESIGN.md

## 0. Agent instruction

If you are an AI design/coding agent working on VBOS, read this file before proposing or implementing UI.

Do not treat this document as permission to rebuild VBOS from scratch.

Preserve existing canonical entities, IDs, services, data relations, business rules, permissions, TEST/STAGING/PROD boundaries, and working legacy behavior.

UI v2 is a presentation and interaction layer over existing VBOS authority.

For prototype work:

1. preserve the current data model and service contracts;
2. do not invent a new backend;
3. do not create a second source of truth;
4. do not change Sheets/schema/IDs/relations;
5. do not introduce fake production metrics;
6. build one bounded surface at a time;
7. verify desktop and mobile separately;
8. prefer contextual panels and in-place actions over needless full-page navigation;
9. use progressive hydration instead of blocking the entire UI on slow secondary data;
10. keep the interface useful before making it beautiful.

---

# 1. Product design thesis

VBOS is a **Business Operating System**, not a spreadsheet with buttons and not a generic CRM.

The interface must communicate:

- operational control;
- financial clarity;
- speed;
- precision;
- calm confidence;
- high information density without visual noise;
- strong continuity between CRM, Object, WorkOrder, Estimator, Calendar, Finance, Procurement, Engineering, Documents, Analytics and Admin.

The user should feel that one system understands the whole business chain.

Canonical chain examples:

`Lead -> Client -> Object -> WorkOrder`

Operational facts, finance, scheduling, engineering and documents remain connected to canonical entities instead of becoming isolated mini-apps.

The UI should reduce context switching.

Default design principle:

`find -> inspect -> act -> continue`

not:

`open page -> open another page -> lose context -> go back -> repeat`.

---


# 1.1 Prototype validation findings — A/B round 1

Two independent Object Workspace prototypes were generated from `VBOS_DESIGN_v0_1.md`.

The first round produced a useful split:

- **Prototype A strength:** stronger whole-page Object Workspace composition. Important facts are visible without requiring many secondary panels.
- **Prototype B strength:** stronger interaction architecture. Side Panel, nested navigation, collapsible navigation, command/search and state handling are more developed.
- **Shared success:** both independently converged on the same core design language: graphite shell, restrained brass accent, pearl text, compact dense work surfaces, Entity Workspace, Timeline, Side Panel and command/search.
- **Conclusion:** the design contract is specific enough to shape output consistently, but v0.2 must more clearly separate **what belongs on the base workspace** from **what belongs in contextual drill-down**.

Validated desktop direction:

`A composition + B interaction depth`

This does **not** mean copying either prototype literally.

Mobile remains provisional. The current A/B review primarily validated desktop / desktop-mode behavior, not a final native mobile information architecture.

## 1.2 Base workspace vs contextual drill-down

The base Entity Workspace should answer the majority of routine questions **without requiring a panel**.

Default base-workspace content for Object:

- entity identity;
- status and owner;
- immediate attention;
- summary strip;
- WorkOrders;
- Timeline;
- Client summary;
- Finance summary;
- Engineering summary;
- Documents summary.

Contextual Side Panel is for:

- details;
- editing;
- focused actions;
- related-record inspection;
- nested navigation;
- document preview;
- financial fact drill-down;
- WorkOrder drill-down.

Rule:

`overview stays visible -> details open contextually -> user returns without losing position`

Do not force the user to open a panel merely to understand the current Object.


# 2. Visual character

## 2.1 Personality

VBOS should feel:

- premium, but not decorative;
- technical, but not cold;
- dense, but not cramped;
- modern, but not trendy;
- dark-first, but readable for long working sessions;
- fast and direct;
- tool-like rather than marketing-like.

Visual shorthand:

`Graphite OS + warm brass signal + pearl text + disciplined data surfaces`.

## 2.2 What creates the premium feeling

Premium does NOT mean:

- large shadows;
- glossy gradients everywhere;
- glass cards everywhere;
- oversized hero typography;
- gold borders around everything;
- excessive animation.

Premium comes from:

- exact spacing;
- typography hierarchy;
- restrained accent usage;
- consistent surface ladder;
- thin borders;
- correct states;
- calm charts;
- excellent empty/loading/error states;
- context-preserving interactions;
- responsive behavior that feels intentionally designed.

---

# 3. Reference provenance and reuse rules

VBOS may learn from external products, but must remain its own system.

## 3.1 Twenty

Reference:
`https://github.com/twentyhq/twenty`

Primary use:

- App Shell concepts;
- desktop navigation drawer;
- separate mobile navigation model;
- Entity / Record Workspace architecture;
- contextual Side Panel;
- command/search interaction;
- saved views;
- Table / Kanban / Calendar as views of the same canonical records;
- timeline and record widgets.

License boundary:

- main Twenty application: mostly AGPLv3, with some Enterprise-marked files;
- `packages/twenty-ui`: MIT.

Adoption:

- Twenty application code: DESIGN_REFERENCE_ONLY / CONCEPT_ONLY by default;
- `twenty-ui`: possible future SMALL_LIBRARY_DEPENDENCY or selective code adaptation after a dedicated compatibility/dependency review;
- do not make VBOS architecture conform to Twenty.

## 3.2 VoltAgent awesome-design-md

Reference:
`https://github.com/VoltAgent/awesome-design-md`

License:
MIT.

This design contract is informed by design-analysis documents for:

- Apple;
- Linear;
- Raycast;
- Superhuman-inspired analysis;
- Vercel-inspired analysis.

Use design principles, tokens, interaction ideas and anti-patterns.

Do not copy trademarks, logos, proprietary assets, product names, screenshots, or brand-specific visual identity.

## 3.3 Rivera experiment

Rivera's CRM workflow is useful as a process reference:

`working structure -> stop -> separate visual pass -> exact design reference -> desktop/mobile verification -> short iterations`.

The graphite / gold premium direction is useful as inspiration, not as a brand to copy.

---

# 4. Core visual tokens

## 4.1 Colors — dark default

```yaml
colors:
  canvas: "#0B0D0F"
  surface-1: "#111418"
  surface-2: "#171B20"
  surface-3: "#1D2228"
  surface-4: "#242A31"

  hairline: "#2B323A"
  hairline-strong: "#3C4651"

  ink: "#F4F1E8"
  body: "#C4BFB5"
  mute: "#8E8A82"
  faint: "#68655F"

  accent: "#D2B06A"
  accent-hover: "#E0C27C"
  accent-pressed: "#B99550"
  accent-soft: "rgba(210,176,106,0.12)"
  on-accent: "#151719"

  success: "#5DBE8B"
  success-soft: "rgba(93,190,139,0.12)"
  warning: "#E0A458"
  warning-soft: "rgba(224,164,88,0.12)"
  danger: "#E17178"
  danger-soft: "rgba(225,113,120,0.12)"
  info: "#72A8DC"
  info-soft: "rgba(114,168,220,0.12)"

  overlay: "rgba(0,0,0,0.62)"
  selection: "rgba(210,176,106,0.16)"
```

### Color rules

- `accent` is a **signal**, not wallpaper.
- Use brass/gold for primary action, current selection, key business emphasis and active focus.
- Do not use gold for every icon, border or KPI.
- Semantic colors have meaning only:
  - green = success / healthy / completed;
  - amber = warning / attention / pending;
  - red = destructive / failed / overdue / critical;
  - blue = neutral informational state.
- Never encode a status by color alone. Pair color with text/icon/shape.
- Avoid purple AI gradients.
- Avoid rainbow charts unless the data genuinely requires categorical colors.

---

# 5. Typography

Use a system-safe stack that works in the existing web runtime.

```yaml
typography:
  family-ui: "Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
  family-mono: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"

  display:
    size: 32px
    weight: 600
    lineHeight: 1.15
    letterSpacing: -0.7px

  title:
    size: 24px
    weight: 600
    lineHeight: 1.2
    letterSpacing: -0.4px

  heading:
    size: 18px
    weight: 600
    lineHeight: 1.3
    letterSpacing: -0.15px

  body:
    size: 14px
    weight: 400
    lineHeight: 1.5

  body-strong:
    size: 14px
    weight: 500
    lineHeight: 1.5

  small:
    size: 12px
    weight: 400
    lineHeight: 1.4

  small-strong:
    size: 12px
    weight: 500
    lineHeight: 1.4

  metric-xl:
    size: 28px
    weight: 600
    lineHeight: 1.1
    letterSpacing: -0.5px

  metric:
    size: 20px
    weight: 600
    lineHeight: 1.2

  technical:
    family: family-mono
    size: 12px
    weight: 400
    lineHeight: 1.4
```

### Typography rules

- App UI is not a marketing landing page. Do not use 64–80px headlines.
- Default body text is compact because VBOS is a work surface.
- Use `technical` only for IDs, versions, codes, timestamps, engineering values or diagnostic metadata.
- Do not use monospace for normal body copy.
- Use at most three weights in ordinary UI: 400 / 500 / 600.
- Avoid full-uppercase labels except very short taxonomy labels.
- Russian and Armenian text must be tested; do not design widths only for short English labels.

---

# 6. Spacing

Base unit: `4px`.

```yaml
spacing:
  0: 0px
  0_5: 2px
  1: 4px
  1_5: 6px
  2: 8px
  3: 12px
  4: 16px
  5: 20px
  6: 24px
  8: 32px
  10: 40px
  12: 48px
  16: 64px
```

Rules:

- dense control gaps: 4–8px;
- normal sibling gap: 8–12px;
- card padding: 16px default, 20–24px for analytical cards;
- section gap inside workspace: 24–32px;
- avoid arbitrary values when a token fits;
- dense information should come from hierarchy, not from removing all whitespace.

---

# 7. Shape and elevation

```yaml
radius:
  xs: 4px
  sm: 6px
  md: 8px
  lg: 12px
  xl: 16px
  pill: 9999px
```

Use:

- 6–8px: buttons, inputs, compact controls;
- 10–12px: cards, panels, command palette;
- 16px: large modal/sheet only;
- pill: statuses, segmented controls, tiny badges — not every button.

Elevation:

```yaml
elevation:
  flat: "none"
  panel: "0 8px 24px rgba(0,0,0,0.22)"
  floating: "0 16px 48px rgba(0,0,0,0.34)"
```

Rules:

- surface level + hairline border should create most depth;
- do not place shadows on every card;
- cards should usually feel integrated into the workspace, not floating independently;
- optional blur is allowed only for true overlays or floating navigation surfaces.

---

# 8. Motion

```yaml
motion:
  instant: 75ms
  fast: 150ms
  normal: 240ms
  deliberate: 360ms
```

Use motion for:

- expand/collapse;
- panel entry/exit;
- state changes;
- drag/drop feedback;
- navigation continuity;
- optimistic action acknowledgment.

Do not animate:

- every number;
- every card on page load;
- charts for decoration;
- background continuously without functional meaning.

Respect `prefers-reduced-motion`.

No essential information may depend on animation.

---

# 9. Desktop App Shell

Desktop should feel like a workbench.

## 9.1 Navigation

Desktop navigation should support:

- expanded mode;
- collapsed icon mode;
- persistent active context;
- optional resize only if a real pilot proves it useful;
- global search;
- Home;
- My Work;
- primary business modules;
- Engineering;
- Analytics;
- Settings/Admin.

Suggested dimensions:

```yaml
desktop-nav:
  collapsedWidth: 56px
  defaultWidth: 240px
  minExpandedWidth: 208px
  maxExpandedWidth: 320px
```

Navigation should not expose every feature at once.

Use:

`primary destinations -> workspace-specific navigation -> contextual actions`.

## 9.2 Top bar

Top bar contains only cross-context controls:

- current workspace / entity breadcrumb;
- search / command trigger;
- essential global alerts;
- user / role context;
- one global create/quick action if justified.

Do not duplicate every page action in the global top bar.

---

# 10. Mobile App Shell

Mobile is not a compressed desktop.

On mobile:

- do not render desktop sidebar as a narrow drawer by default;
- use a dedicated mobile navigation model;
- prioritize thumb reach;
- keep critical actions in the lower half of the viewport when practical;
- make contextual panels full-screen when necessary;
- convert dense tables to purpose-built lists/cards;
- keep search globally available.

Provisional mobile navigation:

1. Home
2. My Work
3. Search
4. More

A context-specific primary action may float above or integrate with the bottom bar, but avoid a permanent generic `+` if its meaning changes unpredictably.

Target sizes:

```yaml
mobile:
  minTouchTarget: 44px
  bottomBarMinHeight: 56px
  pageHorizontalPadding: 12px
  cardPadding: 12px
```

Respect safe-area insets.

---

# 11. Global Search and Command Layer

VBOS should have one global search/command surface.

Desktop trigger:

`Cmd/Ctrl + K`

Mobile:

Search item in bottom navigation or top-level search action.

The command surface should understand context.

Examples:

- global;
- current Client;
- current Object;
- current WorkOrder;
- current record selection;
- current screen;
- user permission / role.

Possible commands:

- open entity;
- create entity;
- add interaction;
- create WorkOrder;
- open Estimate;
- attach document;
- open Engineering;
- filter current records;
- change view;
- jump to Finance;
- copy ID/link;
- run allowed admin action.

Search results should be grouped and ranked.

Do not mix destructive commands into ordinary search results without clear visual separation.

---

# 12. Contextual Side Panel

Side Panel is a core UI primitive.

Desktop:

- default width: 480px;
- comfortable range: 420–600px;
- can expand into full workspace;
- maintains an internal navigation stack.

Mobile:

- becomes a full-screen routed sheet/workspace;
- Back replaces redundant Close when navigating nested content.

Panel supports:

- Back;
- Close;
- Expand;
- context title/chips;
- local search when relevant;
- contextual actions;
- nested record navigation.

Use Side Panel for:

- quick entity inspection;
- related Client/Object/WorkOrder drill-down;
- nested related-record navigation;
- document preview;
- task details;
- timeline event;
- lightweight edit;
- related finance fact;
- material/procurement detail;
- contextual creation when the parent entity is already known.

Validated rule from prototype review:

- Side Panel **must deepen the current workspace, not replace it**.
- The base Object Workspace should remain informative before any panel opens.
- Opening a related entity should not erase the originating context.
- Nested panel navigation is desirable when the user follows relationships such as `WorkOrder -> Client -> Object`.
- Back should restore the prior panel state.
- Close should restore focus and the exact underlying workspace position where practical.

Do not use Side Panel for a complex workflow that genuinely needs a full dedicated workspace.

---

# 13. Entity Workspace

Entity Workspace is the main pattern for complex VBOS entities.

Candidate entities:

- Lead;
- Client;
- Object;
- WorkOrder;
- Estimate;
- Purchase;
- Engineering Project.

## 13.1 Header

Entity header contains:

- entity icon/avatar if meaningful;
- primary name;
- human-readable identifier;
- status;
- owner/assignee;
- critical warning if any;
- one primary action;
- compact secondary actions.

Avoid action-button rows with 8–12 equal-priority buttons.

## 13.2 Attention + Summary strip

Immediately answer:

- what is this;
- current state;
- what needs attention;
- next action;
- money / time / capacity summary when relevant.

When there is a genuinely actionable issue, prefer one compact attention band above the summary strip instead of sprinkling multiple warning cards around the page.

The summary strip should be horizontally scannable and compact.

For Object, a strong default is:

- next action;
- active WorkOrders;
- finance;
- deadline / schedule;
- engineering state.

Avoid repeating the same fact in three different cards.

## 13.3 Workspace sections/widgets

The desktop Object Workspace should prefer a **stable two-zone composition**:

**Primary work zone**
- WorkOrders / current execution;
- Timeline / history;
- local loading / empty / attention state demonstrations only in prototype mode.

**Secondary context zone**
- Client;
- Finance;
- Engineering;
- Documents;
- Materials / Procurement when relevant.

Potential widgets elsewhere in VBOS:

- Fields / Summary
- Timeline
- Tasks
- Notes
- Files
- Finance
- Schedule
- Estimate
- WorkOrders
- Engineering
- Materials
- Calendar
- Related entities
- AI / Insights

The page must not become a wall of unrelated cards. Use a few stable work regions and clear hierarchy.

Widgets must use canonical underlying data.

Widgets are not separate databases.

## 13.4 Context retention

Opening a related entity should usually preserve the originating context through Side Panel or routed workspace history.

Back should return the user to the exact previous context.

Prototype-validated preference:

- use the base workspace for broad situational awareness;
- use the Side Panel for depth;
- expand a panel or move to a full workspace only when the task becomes too complex for contextual work.

---

# 14. Views: one dataset, multiple representations

For list-oriented entities, views are saved configurations of the same canonical data.

Supported visual models:

- Table
- Board / Kanban
- Calendar
- Compact List
- Cards only when cards add meaningful scan value

A saved view may remember:

- fields;
- field order;
- filters;
- filter groups;
- sorts;
- grouping;
- compact/default density;
- layout type;
- calendar field;
- board group field;
- visibility.

Examples:

WorkOrders:

- All
- Today
- Mine
- Overdue
- Waiting material
- Waiting client

CRM:

- New
- Follow-up today
- High value
- Capacity risk
- Stale
- Won

Do not create a separate page/module when a saved view solves the problem.

---

# 15. Tables

Desktop tables are first-class work surfaces.

Requirements:

- sticky headers where useful;
- keyboard focus;
- row selection;
- multi-select;
- column resize where useful;
- column visibility;
- sorting;
- filtering;
- grouped rows when justified;
- inline edit only where safe;
- virtualization for large datasets when architecture supports it;
- clear loading/empty/error states.

Density:

```yaml
table:
  compactRowHeight: 32px
  defaultRowHeight: 36px
  touchRowHeight: 44px
  cellHorizontalPadding: 8px
```

Rules:

- do not make every cell a button;
- hover reveals secondary actions;
- selected row must remain obvious;
- keep important identity fields pinned/visible;
- mobile does not render a 12-column table squeezed into 375px.

---

# 16. Board / Kanban

Board is another view of canonical records.

Use when a state/group transition is the primary task.

Requirements:

- drag/drop with clear valid targets;
- keyboard alternative;
- column totals when meaningful;
- optional capacity / value summary;
- quick record preview;
- progressive loading;
- no silent business-rule mutation.

If moving a card has a business consequence, explain it before/after the action.

---

# 17. Calendar

Calendar is a visualization/interaction layer over canonical planning facts.

Do not create a second planning database.

Show:

- working/non-working policy;
- WorkOrders / ScheduleItems;
- capacity;
- company day / special day states;
- conflicts;
- history.

Use semantic colors conservatively.

Calendar must remain useful without relying on color alone.

---

# 18. Cards and widgets

Cards are for information grouping, not decoration.

A card should answer at least one question.

Prototype review showed a specific risk: a right column made of too many isolated cards can make VBOS feel like a dashboard instead of an operating system. Prefer fewer, stronger context regions with internal rows/sections over a stack of many small decorative cards.

Good:

- pipeline value;
- receivables requiring action;
- today's workload;
- overdue items;
- estimator summary;
- material shortage;
- thermal result;
- object risk;
- next recommended action.

Bad:

- a card that contains only a label and icon because the layout "needs another card".

KPI card structure:

`label -> primary value -> context/comparison -> optional tiny trend`.

Use one visual hierarchy across Home, Analytics and Entity Workspace.

---

# 19. Charts

Charts should be calm and interpretable.

Rules:

- one dominant series may use `accent`;
- comparison series should usually be muted;
- semantic colors only when the series represents semantic state;
- avoid rainbow palettes;
- no 3D;
- no decorative gauges when a number + trend is clearer;
- use tooltips for exact values;
- include units;
- preserve readable axes when comparison matters.

Chart animation should be subtle or disabled under reduced motion.

---

# 20. Buttons and actions

## Primary

Use one primary action per local context whenever possible.

```yaml
button-primary:
  background: accent
  foreground: on-accent
  radius: 8px
  heightDesktop: 36px
  heightTouch: 44px
```

## Secondary

Graphite surface + hairline.

## Ghost

Transparent; appears for contextual/low-priority actions.

## Destructive

Never use brand accent. Use danger semantics and require confirmation proportional to risk.

Do not use pill buttons as the default grammar.

---

# 21. Status, badges and priority

Status pills must be compact.

Structure:

`icon/dot + label`

Examples:

- Active
- Waiting client
- Overdue
- Paid
- Draft
- Needs review
- Conflict
- Completed

Avoid displaying every metadata field as a colored pill.

Pills are taxonomy, not decoration.

---
# 22. Forms

Forms should feel fast.

Rules:

- labels remain visible;
- placeholders are examples, not labels;
- errors appear near the field;
- preserve user input after validation failure;
- group fields by business meaning;
- reveal advanced fields progressively;
- use sensible defaults;
- prefer selection/search controls over giant dropdowns;
- mobile input targets >= 44px.

Long multi-stage workflows should show progress and preserve entered data.

---

# 23. Timeline / activity

Timeline is a major VBOS pattern.

Use it to unify:

- interactions;
- status changes;
- WorkOrder events;
- schedule changes;
- finance events;
- documents;
- important system changes.

Timeline event:

`time -> actor/source -> action -> target -> optional detail/action`.

Do not show low-value internal noise by default.

Allow filtering by event type.

---

# 24. Notifications and attention

VBOS should distinguish:

1. information;
2. attention;
3. action required;
4. critical/blocking.

Do not use modal dialogs for routine information.

Prefer:

- inline state;
- attention card;
- toast;
- side panel.

Modal is reserved for:

- destructive confirmation;
- blocking decision;
- short focused creation/edit flow when panel is unsuitable.

---

# 25. Loading, latency and progressive hydration

UI v2 must not disguise slow architecture with animation.

Load in layers:

1. App Shell;
2. identity / page header;
3. critical actionable content;
4. secondary widgets;
5. expensive analytics / history.

Never block the entire screen because one secondary module is slow.

Use:

- skeletons for predictable geometry;
- local loaders for local actions;
- optimistic UI only when safe;
- explicit retry for failed secondary sections.

Preserve VBOS rule:

`KNOWN ID -> NEVER FULL SCAN`

Performance is part of design quality.

---

# 26. Accessibility

Required:

- visible keyboard focus;
- keyboard access to primary workflows;
- minimum 44px touch target on mobile;
- contrast suitable for long sessions;
- reduced-motion support;
- no color-only status meaning;
- labels for icon-only buttons;
- logical focus return after closing dialogs/panels;
- zoom-safe layout;
- RTL must not be broken by hard-coded left/right assumptions where avoidable.

---

# 27. Localization

VBOS UI must tolerate:

- Russian;
- Armenian;
- English technical values.

Rules:

- never assume English-length labels;
- avoid fixed text containers;
- allow wrapping or ellipsis with tooltip where appropriate;
- keep identifiers/amounts readable with localized labels;
- test dates, currencies and long entity names;
- do not encode meaning into Latin abbreviations when an ordinary user needs a human label.

---

# 28. Screen guidance

## Home

Role:
command center, not dashboard wallpaper.

Show:

- what requires attention;
- what should happen today;
- money/business pulse;
- active work;
- capacity/schedule signal;
- CRM follow-up;
- shortcuts to current context.

Keep analytical depth behind click-through/panel.

## My Work

Optimize for:

- today's actions;
- priority;
- due/overdue;
- quick completion/update;
- context preview without leaving the list.

## CRM / Lead

Optimize for:

- next action;
- interaction history;
- linked Client/Object/WorkOrder;
- pipeline context;
- capacity/business context where accepted.

## Client

Treat as entity workspace.

## Object

Strong candidate for the first UI v2 prototype because it naturally tests:

- entity identity;
- navigation;
- related records;
- timeline;
- finance;
- work;
- documents;
- engineering;
- desktop and mobile density;
- contextual side panel.

This is a prototype recommendation, not a frozen implementation decision.

## WorkOrder

Optimize for:

- execution;
- people;
- time;
- schedule;
- materials;
- estimate;
- financial state;
- close flow.

## Estimator

Optimize for:

- rapid entry;
- searchable services/materials;
- totals always visible;
- minimal context switching;
- safe save/version behavior.

## Finance

Optimize for:

- clarity and auditability;
- amounts, dates and provenance;
- avoid decorative financial charts when transactional detail is the task.

## Engineering

Engineering canvas/tool surfaces may use a denser specialist mode, but should retain the same shell, typography, commands, statuses and panel grammar.

## Analytics / Deep Insights

Use progressive disclosure:

`signal -> explanation -> supporting data -> action`.

Do not show dozens of charts without a management question.

---

# 29. Anti-patterns

Do NOT:

- turn VBOS into a Twenty clone;
- turn VBOS into Rivera Sales OS;
- turn Object Workspace into a card gallery;
- hide essential context behind panels;
- make Side Panel the only way to understand linked entities;
- build generic "AI SaaS" purple gradients;
- make every surface glass;
- use gold borders around everything;
- use giant marketing typography inside operational screens;
- build walls of equal-priority cards;
- show 10 primary actions at once;
- create a page when a saved view or side panel is enough;
- create duplicate data to support a new UI;
- hide performance problems under loaders;
- squeeze desktop tables into mobile;
- animate for decoration;
- overuse pill buttons;
- use icons without labels where meaning is not obvious;
- copy external trademarks/assets;
- introduce new backend/schema merely to reproduce a reference design.

---

# 30. Design quality checklist

Before accepting a UI v2 surface, verify:

### Product
- Does it answer a real business question?
- Is canonical data still canonical?
- Does it reduce context switching?
- Is the next useful action obvious?

### Visual
- Is accent usage restrained?
- Is hierarchy clear without heavy shadows?
- Are spacing and radii tokenized?
- Does it still look good with real dense data?

### Interaction
- Does Back return to the correct context?
- Are keyboard and touch paths both viable?
- Are destructive actions protected?
- Are loading/error/empty states designed?

### Mobile
- Is this a deliberate mobile layout rather than squeezed desktop?
- Are primary controls thumb-reachable?
- Are touch targets at least 44px?
- Does it work at ~375px width?

### Performance
- Does critical content render before secondary analytics?
- Are local operations locally loaded?
- Are known-ID reads bounded?
- Is heavy content progressive?

### Accessibility
- Is focus visible?
- Is reduced motion supported?
- Are statuses understandable without color?
- Is contrast sufficient?

---

# 31. Migration strategy

UI v2 must be gradual.

Required sequence:

`UI Shell v2`
`-> one pilot screen`
`-> runtime acceptance`
`-> shared primitives`
`-> second screen`
`-> gradual migration`

Do not rewrite all screens at once.

Existing working business logic remains behind the UI.

A screen may be:

- KEEP
- KEEP_BUT_RESTYLE
- RESTRUCTURE
- REPLACE_INTERACTION
- NEW_PATTERN_REQUIRED

Do not choose a status without inspecting the existing runtime.

---

# 32. Initial reusable primitive set

Build only after the design contract is accepted.

Potential shared primitives:

- AppShell
- DesktopNavigation
- MobileNavigation
- TopBar
- CommandPalette
- GlobalSearch
- EntityHeader
- EntitySummaryStrip
- SidePanel
- BottomSheet
- StatusPill
- MetricCard
- InsightCard
- AttentionCard
- WidgetShell
- ViewSwitcher
- FilterBar
- DataTable
- MobileRecordList
- Board
- Timeline
- EmptyState
- Skeleton
- Toast
- ConfirmDialog
- ActionMenu
- QuickAction

Do not build primitives before a real pilot proves they are needed.

---

# 33. Prototype instruction for Claude / another design agent

When asked to create a visual prototype from this file:

1. Read this whole `VBOS_DESIGN.md`.
2. Do not redesign business logic.
3. Use realistic but explicitly demo-only sample data.
4. Start with one surface only.
5. Prefer `Object Workspace` as the first comprehensive experiment unless the user specifies another screen.
6. Use the validated composition:
   - base Object Workspace contains the important context;
   - Side Panel adds depth rather than replacing the page;
   - nested panel navigation is supported;
   - command/search remains globally available;
   - desktop navigation can collapse.
7. Demonstrate:
   - desktop shell;
   - entity header;
   - one compact attention band when relevant;
   - summary strip;
   - WorkOrders;
   - Timeline;
   - Client / Finance / Engineering / Documents context;
   - contextual Side Panel with nested navigation;
   - command/search;
   - loading/empty/error/attention state;
   - keyboard focus;
   - reduced-motion behavior.
8. Mobile must be designed separately, not inferred by squeezing the desktop page.
9. Check at minimum:
   - 1440px desktop;
   - 1024px desktop/tablet;
   - 375px mobile.
10. Prototype-only review controls must be visually isolated and must never be mistaken for product UI.
11. Stop after the prototype and show the result before expanding to other modules.
12. Do not infer approval to migrate existing runtime.
13. Do not copy Twenty/Rivera/Apple/Linear/Raycast/Superhuman/Vercel branding or assets.

---

# 34. Current design direction after A/B prototype review

The initial hypothesis survived the first prototype round, but is now more specific.

Validated direction:

**Base workspace**
- composition closer to Prototype A;
- important Object context visible immediately;
- stable WorkOrders + Timeline primary zone;
- Client / Finance / Engineering / Documents visible as compact secondary context;
- restrained cards;
- clear attention band;
- compact summary strip.

**Interaction layer**
- depth closer to Prototype B;
- collapsible desktop navigation;
- contextual Side Panel;
- nested Side Panel navigation;
- command/search;
- richer loading / empty / attention states;
- explicit reduced-motion behavior.

**Visual system**
- graphite surface ladder;
- pearl text;
- restrained brass accent;
- hairline borders;
- minimal shadows;
- dense but calm typography.

This is now the preferred direction for the next Object Workspace control prototype.

Mobile architecture is still provisional and must be validated separately.

# 35. Research status

Confirmed / usable now:

- Twenty reference repository identified.
- Twenty application licensing boundary identified.
- `twenty-ui` MIT package identified.
- VoltAgent `awesome-design-md` identified as MIT.
- Apple / Linear / Raycast / Superhuman-inspired / Vercel-inspired design analyses reviewed.
- Rivera CRM prompt sequence reconstructed from the supplied guide.
- Two independent Object Workspace prototypes generated from v0.1 were statically reviewed.
- Desktop visual review confirmed a common graphite/brass design language.
- Prototype A validated the stronger base-workspace composition.
- Prototype B validated the stronger interaction architecture.
- VBOS current runtime authority remains GitHub `main`.
- No runtime changes were made during this design pass.

Open questions for later research:

- exact final visual density after real VBOS data is inserted;
- real native mobile behavior at ~375px, independent of desktop-mode simulation;
- light theme need/timing;
- final mobile bottom-nav information architecture;
- exact Home composition;
- whether Object remains the runtime pilot after one more control prototype;
- whether any `twenty-ui` code should ever be imported versus independently implementing equivalent primitives;
- exact icon system;
- final chart library/style;
- detailed accessibility contrast audit;
- runtime performance budget for UI v2 primitives.

---

# 36. Governance receipt

WORKFLOW_MODE: ECOSYSTEM_PLANNING

RUNTIME_CHANGED: NO

SCHEMA_CHANGED: NO

MIGRATION_PLAN: NOT_REQUIRED

FILES_TO_COPY:
- `VBOS_DESIGN_v0_2.md` only as a design/research artifact.
- Do not copy external runtime source code into VBOS from this document.

INSTALL_VERIFICATION:
- Not applicable. No runtime installation was performed.

RESIDUAL_RISKS:
- Design language is validated only through standalone prototypes, not live VBOS runtime.
- Mobile information architecture remains provisional and was not fully validated by the A/B desktop review.
- Real VBOS data density may expose additional layout problems.
- External reference documents may evolve.
- Any future code reuse still requires exact version/license/dependency review.
- `twenty-ui` compatibility with the current legacy GAS runtime is not established.

TEST_LEVEL: STATIC_ONLY