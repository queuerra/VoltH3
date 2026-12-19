export function GenerationTime({ seconds }: { seconds?: number }) {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0)
    return null;

  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  return (
    <small>
      生成時間 {hours > 0 && `${hours}時間`}
      {total >= 60 && `${minutes}分`}
      {total < 1 ? "1秒未満" : `${total % 60}秒`}
    </small>
  );
}
