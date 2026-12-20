export function GenerationTime({ seconds }: { seconds?: number }) {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0)
    return null;

  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  return (
    <small>
      Generation time: {hours > 0 && `${hours}h `}
      {total >= 60 && `${minutes}m `}
      {total < 1 ? "under 1s" : `${total % 60}s`}
    </small>
  );
}
