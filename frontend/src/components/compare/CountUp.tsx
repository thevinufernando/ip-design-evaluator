import { animate, useMotionValue, useTransform, motion } from 'motion/react'
import { useEffect } from 'react'

/** A number that counts up to `value` (cycle counters in results and races). */
export default function CountUp({ value, duration = 0.9, decimals = 0, className }: { value: number; duration?: number; decimals?: number; className?: string }) {
  const mv = useMotionValue(0)
  const text = useTransform(mv, (v) => v.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }))
  useEffect(() => {
    const c = animate(mv, value, { duration, ease: 'easeOut' })
    return () => c.stop()
  }, [mv, value, duration])
  return <motion.span className={className}>{text}</motion.span>
}
