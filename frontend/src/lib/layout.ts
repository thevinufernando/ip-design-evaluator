/** Width of the activity drawer. On wide screens it is docked: the page shifts left by this much. */
export const DRAWER_W = 448
/** Viewport width from which the drawer docks beside the page instead of covering it. */
export const DOCK_QUERY = '(min-width: 1024px)'
/** Shared spring so the drawer and the shifting page move together. */
export const DRAWER_SPRING = { type: 'spring', damping: 32, stiffness: 300 } as const
