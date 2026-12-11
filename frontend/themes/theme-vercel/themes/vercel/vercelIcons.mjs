import { createElement } from 'react';

const svgIcon = (...children) =>
  createElement(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.75,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      width: '1em',
      height: '1em',
      'aria-hidden': true,
    },
    ...children,
  );

export const vercelIconRegistry = {
  // Bespoke Nexus Radiant Nexus Orbit brand mark (optical pulse + twin territory orbit arcs, 24x24 grid)
  'nexus:brand': createElement(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      viewBox: '0 0 24 24',
      fill: 'currentColor',
      width: '1em',
      height: '1em',
      'aria-hidden': true,
    },
    createElement('path', {
      d: 'M 12 6.2 C 12.6 10.1 13.9 11.4 17.8 12 C 13.9 12.6 12.6 13.9 12 17.8 C 11.4 13.9 10.1 12.6 6.2 12 C 10.1 11.4 11.4 10.1 12 6.2 Z',
    }),
    createElement('path', {
      d: 'M 4.4 15.2 A 8.4 8.4 0 0 1 15.2 4.4 L 14.1 7.1 A 5.6 5.6 0 0 0 7.1 14.1 Z',
    }),
    createElement('path', {
      d: 'M 19.6 8.8 A 8.4 8.4 0 0 1 8.8 19.6 L 9.9 16.9 A 5.6 5.6 0 0 0 16.9 9.9 Z',
    }),
  ),

  // Existing sidebar rail toggle icon
  'nexus:sidebar': svgIcon(
    createElement('rect', { x: 3, y: 3, width: 18, height: 18, rx: 2.5 }),
    createElement('line', { x1: 9, y1: 3, x2: 9, y2: 21 }),
  ),

  // Admin -> Service Plans: Tiered service package podiums
  'nexus:plans': svgIcon(
    createElement('path', { d: 'M3 21h18' }),
    createElement('rect', { x: 4, y: 13, width: 4, height: 8, rx: 1 }),
    createElement('rect', { x: 10, y: 8, width: 4, height: 13, rx: 1 }),
    createElement('rect', { x: 16, y: 3, width: 4, height: 18, rx: 1 }),
  ),

  // Admin -> Products & Equipment: Isometric 3D merchandise cube box
  'nexus:products': svgIcon(
    createElement('path', {
      d: 'M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z',
    }),
    createElement('path', { d: 'm3.3 7 8.7 5 8.7-5' }),
    createElement('line', { x1: 12, y1: 12, x2: 12, y2: 22 }),
  ),

  // Admin -> Territory Cities: Modern metropolitan skyline with skyscraper spire
  'nexus:cities': svgIcon(
    createElement('path', { d: 'M2 21h20' }),
    createElement('path', { d: 'M4 21V9a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v12' }),
    createElement('path', { d: 'M10 21V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v16' }),
    createElement('path', { d: 'M16 21V12a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v9' }),
    createElement('line', { x1: 13, y1: 1, x2: 13, y2: 4 }),
    createElement('line', { x1: 6, y1: 13, x2: 8, y2: 13 }),
    createElement('line', { x1: 12, y1: 9, x2: 14, y2: 9 }),
    createElement('line', { x1: 12, y1: 13, x2: 14, y2: 13 }),
    createElement('line', { x1: 18, y1: 15, x2: 19, y2: 15 }),
  ),

  // Admin -> Employees: Employee ID credential lanyard badge
  'nexus:employees': svgIcon(
    createElement('path', { d: 'M12 1v3' }),
    createElement('rect', { x: 4, y: 4, width: 16, height: 17, rx: 2.5 }),
    createElement('line', { x1: 9, y1: 7.5, x2: 15, y2: 7.5 }),
    createElement('circle', { cx: 12, cy: 12, r: 2.5 }),
    createElement('line', { x1: 8, y1: 17, x2: 16, y2: 17 }),
  ),

  // Admin & Retail -> Customers: Individual subscriber customer profile
  'nexus:customers': svgIcon(
    createElement('circle', { cx: 12, cy: 7, r: 4 }),
    createElement('path', { d: 'M5 21v-1.5a6.5 6.5 0 0 1 14 0V21' }),
  ),

  // Admin -> Retail Outlets: Retail storefront outlet with canopy awning
  'nexus:shops': svgIcon(
    createElement('path', { d: 'M3 9l2-5h14l2 5' }),
    createElement('path', { d: 'M20 9v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V9' }),
    createElement('line', { x1: 3, y1: 9, x2: 21, y2: 9 }),
    createElement('line', { x1: 9, y1: 4, x2: 9, y2: 9 }),
    createElement('line', { x1: 15, y1: 4, x2: 15, y2: 9 }),
    createElement('path', { d: 'M10 21v-5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v5' }),
  ),

  // Admin -> Vendors: Hardware & equipment supplier delivery truck
  'nexus:vendors': svgIcon(
    createElement('path', { d: 'M2 4h12a1 1 0 0 1 1 1v11H2a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z' }),
    createElement('path', { d: 'M15 8h4.5a1.5 1.5 0 0 1 1.2.6L23 12v4a1 1 0 0 1-1 1h-7' }),
    createElement('circle', { cx: 6, cy: 18, r: 2 }),
    createElement('circle', { cx: 18, cy: 18, r: 2 }),
    createElement('line', { x1: 8, y1: 17, x2: 16, y2: 17 }),
    createElement('line', { x1: 1, y1: 17, x2: 4, y2: 17 }),
    createElement('line', { x1: 20, y1: 17, x2: 23, y2: 17 }),
  ),

  // Admin -> Equipment Purchases: Procurement cart carrying equipment crate
  'nexus:purchases': svgIcon(
    createElement('circle', { cx: 8, cy: 20, r: 1.5 }),
    createElement('circle', { cx: 18, cy: 20, r: 1.5 }),
    createElement('path', {
      d: 'M2 3h3.5l2.4 10.5a1.5 1.5 0 0 0 1.5 1.2h8.4a1.5 1.5 0 0 0 1.5-1.1l1.7-6.6H6.5',
    }),
    createElement('rect', { x: 10, y: 6, width: 5, height: 4, rx: 1 }),
  ),

  // Admin & Billing -> Vendor Payments & Payment Processing: Bank card with EMV chip
  'nexus:payments': svgIcon(
    createElement('rect', { x: 2, y: 5, width: 20, height: 14, rx: 2.5 }),
    createElement('line', { x1: 2, y1: 9.5, x2: 22, y2: 9.5 }),
    createElement('rect', { x: 5, y: 13, width: 4, height: 3, rx: 0.75 }),
    createElement('circle', { cx: 17, cy: 14.5, r: 1.5 }),
  ),

  // Retail -> Service Requests: Customer support service ticket stub with notch cutouts
  'nexus:requests': svgIcon(
    createElement('path', {
      d: 'M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4V8z',
    }),
    createElement('line', { x1: 9, y1: 7, x2: 9, y2: 17, strokeDasharray: '1.5 2' }),
    createElement('line', { x1: 12, y1: 10, x2: 17, y2: 10 }),
    createElement('line', { x1: 12, y1: 14, x2: 15, y2: 14 }),
  ),

  // Retail & Technical -> Orders & Feedback / All Orders: Order checklist clipboard with checkmark
  'nexus:orders': svgIcon(
    createElement('rect', { x: 4, y: 4, width: 16, height: 17, rx: 2.5 }),
    createElement('path', { d: 'M9 4.5V3a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 3v1.5' }),
    createElement('path', { d: 'm8 11.5 2 2 4.5-4.5' }),
    createElement('line', { x1: 8, y1: 16, x2: 16, y2: 16 }),
  ),

  // Retail -> Billing & Payments: Bifold finance wallet with secured clasp
  'nexus:billing': svgIcon(
    createElement('rect', { x: 2, y: 6, width: 20, height: 13, rx: 2.5 }),
    createElement('path', { d: 'M2 10h20' }),
    createElement('path', {
      d: 'M16 11.5h4a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1z',
    }),
    createElement('circle', { cx: 18, cy: 13.5, r: 0.75 }),
  ),

  // Technical -> Feasibility Assessments: Site inspection magnifier with feasibility check
  'nexus:assessments': svgIcon(
    createElement('circle', { cx: 11, cy: 11, r: 6.5 }),
    createElement('path', { d: 'm8.5 11 2 2 3.5-3.5' }),
    createElement('line', { x1: 16, y1: 16, x2: 21, y2: 21 }),
  ),

  // Technical -> Connection Activation: Interlocking network cable link with bridge
  'nexus:connections': svgIcon(
    createElement('path', {
      d: 'M9 15l-2.5 2.5a4 4 0 0 1-5.66-5.66L3.34 9.34a4 4 0 0 1 5.66 0',
    }),
    createElement('path', {
      d: 'M15 9l2.5-2.5a4 4 0 0 1 5.66 5.66l-2.5 2.5a4 4 0 0 1-5.66 0',
    }),
    createElement('line', { x1: 9.5, y1: 14.5, x2: 14.5, y2: 9.5 }),
  ),

  // Technical -> Equipment & Maintenance: Wi-Fi router / ONT gateway with dual antennas and status LEDs
  'nexus:equipment': svgIcon(
    createElement('rect', { x: 3, y: 13, width: 18, height: 7, rx: 2 }),
    createElement('line', { x1: 6, y1: 13, x2: 6, y2: 5 }),
    createElement('line', { x1: 18, y1: 13, x2: 18, y2: 5 }),
    createElement('circle', { cx: 7, cy: 16.5, r: 0.75 }),
    createElement('circle', { cx: 10, cy: 16.5, r: 0.75 }),
    createElement('circle', { cx: 13, cy: 16.5, r: 0.75 }),
    createElement('path', { d: 'M10 8.5a3 3 0 0 1 4 0' }),
    createElement('path', { d: 'M8.5 6a5.5 5.5 0 0 1 7 0' }),
  ),

  // Billing -> Accounts & Invoicing: Accounting invoice bill with serrated tear edge
  'nexus:invoices': svgIcon(
    createElement('path', { d: 'M4 2v19l3-1.5 3 1.5 3-1.5 3 1.5 4-2V2H4z' }),
    createElement('line', { x1: 8, y1: 6.5, x2: 16, y2: 6.5 }),
    createElement('line', { x1: 8, y1: 10.5, x2: 14, y2: 10.5 }),
    createElement('line', { x1: 8, y1: 14.5, x2: 12, y2: 14.5 }),
  ),

  // Billing -> Billing Registry: Master ledger database cylinder stack
  'nexus:registry': svgIcon(
    createElement('ellipse', { cx: 12, cy: 6, rx: 8, ry: 3 }),
    createElement('path', { d: 'M4 6v5c0 1.66 3.58 3 8 3s8-1.34 8-3V6' }),
    createElement('path', { d: 'M4 11v5c0 1.66 3.58 3 8 3s8-1.34 8-3v-5' }),
  ),

  // Retail & Technical -> Connection Lifecycle: Telemetry heartbeat pulse inside circular lifecycle ring
  'nexus:lifecycle': svgIcon(
    createElement('path', { d: 'M21 12a9 9 0 1 1-2.64-6.36' }),
    createElement('polyline', { points: '21 3 21 8 16 8' }),
    createElement('polyline', { points: '6.5 12 9.5 12 11 9 13 15 14.5 12 17.5 12' }),
  ),

  // Admin & Retail -> Customer Documents: Archival folder binder with verification seal
  'nexus:documents': svgIcon(
    createElement('path', {
      d: 'M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6z',
    }),
    createElement('line', { x1: 8, y1: 11, x2: 16, y2: 11 }),
    createElement('line', { x1: 8, y1: 15, x2: 13, y2: 15 }),
  ),

  // Admin & Retail -> Plan Changes: Dual opposing tariff switch arrows
  'nexus:planChanges': svgIcon(
    createElement('path', { d: 'M4 8h15l-3.5-3.5' }),
    createElement('path', { d: 'm15.5 11.5 3.5-3.5' }),
    createElement('path', { d: 'M20 16H5l3.5-3.5' }),
    createElement('path', { d: 'M8.5 19.5 5 16' }),
  ),

  // Admin & Retail -> Queries & FAQ: Support speech dialog bubble with question mark
  'nexus:queries': svgIcon(
    createElement('path', {
      d: 'M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z',
    }),
    createElement('path', { d: 'M9.75 9a2.25 2.25 0 0 1 4.5 0c0 1.5-2.25 2-2.25 3.25' }),
    createElement('circle', { cx: 12, cy: 15.5, r: 0.6 }),
  ),

  // ActionIconButton glyphs (24x24 uniform stroke)
  'nexus:action-view': svgIcon(
    createElement('path', { d: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z' }),
    createElement('circle', { cx: 12, cy: 12, r: 3 }),
  ),
  'nexus:action-edit': svgIcon(
    createElement('path', {
      d: 'M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3Z',
    }),
  ),
  'nexus:action-delete': svgIcon(
    createElement('path', { d: 'M3 6h18' }),
    createElement('path', { d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6' }),
    createElement('path', { d: 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' }),
    createElement('line', { x1: 10, y1: 11, x2: 10, y2: 17 }),
    createElement('line', { x1: 14, y1: 11, x2: 14, y2: 17 }),
  ),
  'nexus:action-archive': svgIcon(
    createElement('rect', { x: 2, y: 3, width: 20, height: 5, rx: 1 }),
    createElement('path', { d: 'M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8' }),
    createElement('line', { x1: 10, y1: 12, x2: 14, y2: 12 }),
  ),
  'nexus:action-deactivate': svgIcon(
    createElement('circle', { cx: 12, cy: 12, r: 10 }),
    createElement('line', { x1: 4.93, y1: 4.93, x2: 19.07, y2: 19.07 }),
  ),
  'nexus:action-reactivate': svgIcon(
    createElement('path', { d: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2' }),
    createElement('circle', { cx: 9, cy: 7, r: 4 }),
    createElement('polyline', { points: '16 11 18 13 22 9' }),
  ),
  'nexus:action-reports': svgIcon(
    createElement('path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }),
    createElement('polyline', { points: '14 2 14 8 20 8' }),
    createElement('line', { x1: 8, y1: 13, x2: 16, y2: 13 }),
    createElement('line', { x1: 8, y1: 17, x2: 13, y2: 17 }),
  ),
  'nexus:action-receipt': svgIcon(
    createElement('path', { d: 'M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z' }),
    createElement('line', { x1: 8, y1: 8, x2: 16, y2: 8 }),
    createElement('line', { x1: 8, y1: 12, x2: 16, y2: 12 }),
    createElement('line', { x1: 8, y1: 16, x2: 12, y2: 16 }),
  ),
  'nexus:action-feedback': svgIcon(
    createElement('path', { d: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' }),
    createElement('line', { x1: 12, y1: 7, x2: 12, y2: 13 }),
    createElement('line', { x1: 9, y1: 10, x2: 15, y2: 10 }),
  ),
  'nexus:action-rate': svgIcon(
    createElement('polygon', {
      points: '12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2',
    }),
  ),
  'nexus:action-pay': svgIcon(
    createElement('rect', { x: 2, y: 5, width: 20, height: 14, rx: 2 }),
    createElement('line', { x1: 2, y1: 10, x2: 22, y2: 10 }),
  ),
  'nexus:action-create-bill': svgIcon(
    createElement('path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }),
    createElement('polyline', { points: '14 2 14 8 20 8' }),
    createElement('line', { x1: 12, y1: 12, x2: 12, y2: 18 }),
    createElement('line', { x1: 9, y1: 15, x2: 15, y2: 15 }),
  ),
  'nexus:action-reverse': svgIcon(
    createElement('path', { d: 'M3 12a9 9 0 1 0 3-6.7L3 8' }),
    createElement('polyline', { points: '3 3 3 8 8 8' }),
  ),
  'nexus:action-reconcile': svgIcon(
    createElement('line', { x1: 12, y1: 3, x2: 12, y2: 21 }),
    createElement('line', { x1: 8, y1: 21, x2: 16, y2: 21 }),
    createElement('path', { d: 'M4 7h16' }),
    createElement('path', { d: 'M4 7l-2 6h6l-2-6' }),
    createElement('path', { d: 'M20 7l-2 6h6l-2-6' }),
  ),
  'nexus:action-approve': svgIcon(
    createElement('circle', { cx: 12, cy: 12, r: 9 }),
    createElement('polyline', { points: '9 12 11 14 15 10' }),
  ),
  'nexus:action-receive': svgIcon(
    createElement('path', { d: 'M21 10V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l2-1.14' }),
    createElement('polyline', { points: '3.29 7 12 12 20.71 7' }),
    createElement('line', { x1: 12, y1: 22, x2: 12, y2: 12 }),
    createElement('polyline', { points: '16 18 18 20 22 16' }),
  ),
  'nexus:action-reject': svgIcon(
    createElement('circle', { cx: 12, cy: 12, r: 9 }),
    createElement('line', { x1: 15, y1: 9, x2: 9, y2: 15 }),
    createElement('line', { x1: 9, y1: 9, x2: 15, y2: 15 }),
  ),
  'nexus:action-survey': svgIcon(
    createElement('rect', { x: 4, y: 4, width: 16, height: 17, rx: 2 }),
    createElement('path', { d: 'M9 4V3a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1' }),
    createElement('polyline', { points: '9 13 11 15 15 11' }),
  ),
  'nexus:action-install': svgIcon(
    createElement('path', {
      d: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z',
    }),
  ),
  'nexus:action-review': svgIcon(
    createElement('path', { d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' }),
    createElement('polyline', { points: '9 12 11 14 15 10' }),
  ),
  'nexus:action-activate': svgIcon(
    createElement('polygon', { points: '13 2 3 14 12 14 11 22 21 10 12 10 13 2' }),
  ),
  'nexus:action-power-on': svgIcon(
    createElement('path', { d: 'M18.36 6.64a9 9 0 1 1-12.73 0' }),
    createElement('line', { x1: 12, y1: 2, x2: 12, y2: 12 }),
  ),
  'nexus:action-suspend': svgIcon(
    createElement('circle', { cx: 12, cy: 12, r: 9 }),
    createElement('line', { x1: 10, y1: 9, x2: 10, y2: 15 }),
    createElement('line', { x1: 14, y1: 9, x2: 14, y2: 15 }),
  ),
  'nexus:action-terminate': svgIcon(
    createElement('path', { d: 'M18.36 6.64A9 9 0 0 1 20.77 15' }),
    createElement('path', { d: 'M6.16 6.16a9 9 0 1 0 12.68 12.68' }),
    createElement('line', { x1: 12, y1: 2, x2: 12, y2: 8 }),
    createElement('line', { x1: 2, y1: 2, x2: 22, y2: 22 }),
  ),
  'nexus:action-replace': svgIcon(
    createElement('polyline', { points: '17 2 21 6 17 10' }),
    createElement('line', { x1: 3, y1: 6, x2: 21, y2: 6 }),
    createElement('polyline', { points: '7 22 3 18 7 14' }),
    createElement('line', { x1: 21, y1: 18, x2: 3, y2: 18 }),
  ),
  'nexus:action-download': svgIcon(
    createElement('path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }),
    createElement('polyline', { points: '7 10 12 15 17 10' }),
    createElement('line', { x1: 12, y1: 15, x2: 12, y2: 3 }),
  ),
  'nexus:action-answer': svgIcon(
    createElement('path', { d: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' }),
    createElement('polyline', { points: '10 8 7 11 10 14' }),
    createElement('path', { d: 'M7 11h7a3 3 0 0 1 3 3v1' }),
  ),
  'nexus:action-timeline': svgIcon(
    createElement('path', { d: 'M3 12a9 9 0 1 0 3-6.7L3 8' }),
    createElement('polyline', { points: '3 3 3 8 8 8' }),
    createElement('polyline', { points: '12 7 12 12 16 14' }),
  ),

  // TopNav -> Role notifications bell icon
  'nexus:bell': svgIcon(
    createElement('path', { d: 'M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9' }),
    createElement('path', { d: 'M13.73 21a2 2 0 0 1-3.46 0' }),
  ),
  'nexus:bell-unread': svgIcon(
    createElement('path', { d: 'M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9' }),
    createElement('path', { d: 'M13.73 21a2 2 0 0 1-3.46 0' }),
    createElement('circle', {
      cx: 19,
      cy: 5,
      r: 2.75,
      fill: 'var(--color-error, #c9303a)',
      stroke: 'var(--color-background-card, #ffffff)',
      strokeWidth: 1.5,
    }),
  ),
};
