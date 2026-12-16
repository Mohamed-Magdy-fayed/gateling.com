import { describe, expect, it } from "vitest";

import { textDirection } from "./text-direction";

describe("textDirection", () => {
  it("reads plain English left to right", () => {
    expect(textDirection("What are your working hours?")).toBe("ltr");
  });

  it("reads plain Arabic right to left", () => {
    expect(textDirection("ايه مواعيد الشغل عندكم؟")).toBe("rtl");
  });

  it("keeps an Arabic reply right to left when it starts with an English word", () => {
    expect(
      textDirection(
        "Gateling بتبني سيستم حجز للعيادات، وأول خطوة استشارة مجانية 30 دقيقة على Google Meet.",
      ),
    ).toBe("rtl");
  });

  it("keeps an English message left to right when it holds one Arabic word", () => {
    expect(
      textDirection(
        "We are open Sunday to Thursday (الأحد للخميس), 10 AM to 6 PM.",
      ),
    ).toBe("ltr");
  });

  it("treats numbers and symbols alone as left to right", () => {
    expect(textDirection("+20 122 000 0003")).toBe("ltr");
    expect(textDirection("")).toBe("ltr");
  });
});
