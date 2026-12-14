import { describe, expect, it } from "vitest";
import { amountInWords, integerInWords } from "../modules/billing/words";

describe("amounts in words", () => {
  it("counts in thousands, lakhs and crores", () => {
    expect(integerInWords("0")).toBe("Zero");
    expect(integerInWords("15")).toBe("Fifteen");
    expect(integerInWords("105")).toBe("One Hundred Five");
    expect(integerInWords("1000")).toBe("One Thousand");
    expect(integerInWords("1234567")).toBe("Twelve Lakh Thirty-Four Thousand Five Hundred Sixty-Seven");
    expect(integerInWords("10000000")).toBe("One Crore");
    expect(integerInWords("1500000000")).toBe("One Hundred Fifty Crore");
  });
  it("adds the currency, the paisa and Only", () => {
    expect(amountInWords("250.00")).toBe("Two Hundred Fifty Taka Only");
    expect(amountInWords("250.5")).toBe("Two Hundred Fifty Taka and Fifty Paisa Only");
    expect(amountInWords("1.05", "USD")).toBe("One Dollar and Five Cents Only");
    expect(amountInWords("99.99", "JPY")).toBe("Ninety-Nine JPY and Ninety-Nine Cents Only");
  });
});
