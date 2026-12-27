const megabytes = (digits: number) =>
  new Intl.NumberFormat("en", {
    style: "unit",
    unit: "megabyte",
    maximumFractionDigits: digits,
  });
const [WHOLE, TENTHS] = [megabytes(0), megabytes(1)];

/** "71 MB", "6.1 MB", and at least "0.1 MB" for anything that is there. */
export function sizeText(bytes: number) {
  const size = bytes && Math.max(0.1, bytes / 1_000_000);
  return (size < 9.95 ? TENTHS : WHOLE).format(size);
}
