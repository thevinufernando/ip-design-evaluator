import { Boxes, ChartSpline, FileText, FlaskConical, GitCompareArrows, LayoutDashboard, ShieldCheck } from 'lucide-react'

/** The page, top to bottom. Each section is <Section id=...>; the nav highlights the one on screen. */
export const SECTIONS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'live', label: 'Live Lab', icon: FlaskConical },
  { id: 'compare', label: 'Compare', icon: GitCompareArrows },
  { id: 'explorer', label: 'Design Explorer', icon: Boxes },
  { id: 'analysis', label: 'Analysis', icon: ChartSpline },
  { id: 'reports', label: 'Reports', icon: FileText },
  { id: 'verification', label: 'Verification', icon: ShieldCheck },
] as const

export type SectionId = (typeof SECTIONS)[number]['id']
