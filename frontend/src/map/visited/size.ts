const small = new Intl.NumberFormat("en", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const large = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });

/** "3.2", then "128". The unit is part of the sentence around it. */
export const sizeText = (squareKilometres: number) =>
  (squareKilometres < 100 ? small : large).format(squareKilometres);
