export function SoundMark() {
  return (
    <span aria-hidden className="sf-mark">
      {[14, 23, 32, 22, 12].map((height, index) => (
        <i key={index} style={{ height }} />
      ))}
    </span>
  )
}
