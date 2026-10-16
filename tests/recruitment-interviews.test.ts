import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveDepartment, saveJob } from "../modules/hr/service";
import { addInterview, getOffer, listInterviews, makeOffer, removeInterview, setOfferState, withdrawOffer } from "../modules/recruitment/interviews";
import { createApplicant, createOpening, hireApplicant, refuseApplicant } from "../modules/recruitment/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, ria: Ctx, rob: Ctx, reader: Ctx, applicant: string, opening: string;

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("interviews");
  await installModules(t, catalogue, ["recruitment"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Recruitment Manager"].map(id));
  ria = await newUser(t, "ria");
  rob = await newUser(t, "rob");
  reader = await newUser(t, "rita");
  for (const u of [ria, rob]) await setUserRoles(boss, u.userId, [id("Recruiter")]);
  await setUserRoles(boss, reader.userId, [id("Recruitment Reader")]);
  const dept = (await saveDepartment(boss, { name: "Kitchen" })).id;
  const job = (await saveJob(boss, { name: "Cook", departmentId: dept })).id;
  opening = (await createOpening(boss, { name: "Line cook", jobId: job, departmentId: dept, positions: 2 })).id;
  applicant = (await createApplicant(ria, { openingId: opening, name: "Nadia Karim", expectedSalary: "30000" })).id;
});
afterAll(closePools);

describe("interview scorecards", () => {
  it("are written by each interviewer, shown with an average and the recommendations", async () => {
    await addInterview(ria, applicant, { rating: 5, recommendation: "hire", strengths: "Quick, calm under pressure", concerns: "" });
    await addInterview(rob, applicant, { rating: 3, recommendation: "maybe", concerns: "Wants evening shifts only" });
    await addInterview(boss, applicant, { rating: 4, recommendation: "hire", heldOn: "2030-01-15" });
    const r = await listInterviews(reader, applicant);
    expect(r.summary).toEqual({ interviews: 3, average: "4.0", hire: 2, maybe: 1, no: 0 });
    expect(r.rows.map((i) => [i.interviewer_name === "" ? "?" : i.rating, i.recommendation])).toEqual(expect.arrayContaining([[5, "hire"], [3, "maybe"], [4, "hire"]]));
    expect(r.rows.find((i) => i.rating === 3)).toMatchObject({ concerns: "Wants evening shifts only", strengths: null });
  });

  it("refuse a rating outside 1 to 5, a missing recommendation, and people who may not write", async () => {
    await expect(addInterview(ria, applicant, { rating: 0, recommendation: "hire" })).rejects.toBeInstanceOf(UserError);
    await expect(addInterview(ria, applicant, { rating: 6, recommendation: "hire" })).rejects.toBeInstanceOf(UserError);
    await expect(addInterview(ria, applicant, { rating: 3, recommendation: "perhaps" as "hire" })).rejects.toBeInstanceOf(UserError);
    await expect(addInterview(reader, applicant, { rating: 3, recommendation: "maybe" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("can be taken back by their author, or by a manager", async () => {
    const mine = (await listInterviews(ria, applicant)).rows.find((i) => i.rating === 5)!;
    await expect(removeInterview(rob, mine.id)).rejects.toBeInstanceOf(ForbiddenError);
    await removeInterview(ria, mine.id);
    const robs = (await listInterviews(ria, applicant)).rows.find((i) => i.rating === 3)!;
    await removeInterview(boss, robs.id);
    expect((await listInterviews(ria, applicant)).summary.interviews).toBe(1);
  });
});

describe("the offer", () => {
  it("is drafted with a salary, sent, and then accepted or declined", async () => {
    expect(await getOffer(ria, applicant)).toBeNull();
    await expect(setOfferState(ria, applicant, "sent")).rejects.toThrow("Make an offer first");
    await makeOffer(ria, applicant, "35000");
    expect(await getOffer(reader, applicant)).toMatchObject({ salary: "35000.00", state: "draft", on: null });
    await expect(setOfferState(ria, applicant, "accepted")).rejects.toThrow("can't become");
    await setOfferState(ria, applicant, "sent");
    expect((await getOffer(ria, applicant))!.on).not.toBeNull();
    await setOfferState(ria, applicant, "declined");
    await makeOffer(ria, applicant, "38000"); // a better offer goes back to draft
    expect(await getOffer(ria, applicant)).toMatchObject({ salary: "38000.00", state: "draft" });
    await setOfferState(ria, applicant, "sent");
    await setOfferState(ria, applicant, "accepted");
    await expect(setOfferState(ria, applicant, "declined")).rejects.toThrow("can't become");
    await expect(withdrawOffer(ria, applicant)).rejects.toThrow("can't be withdrawn");
  });

  it("refuses a bad salary, can be withdrawn before it is accepted, and is not for refused or hired applicants", async () => {
    const other = (await createApplicant(ria, { openingId: opening, name: "Omar Ali" })).id;
    await expect(makeOffer(ria, other, "abc")).rejects.toBeInstanceOf(UserError);
    await expect(makeOffer(ria, other, "0")).rejects.toBeInstanceOf(UserError);
    await expect(makeOffer(reader, other, "100")).rejects.toBeInstanceOf(ForbiddenError);
    await makeOffer(ria, other, "25000");
    await withdrawOffer(ria, other);
    expect(await getOffer(ria, other)).toBeNull();
    await refuseApplicant(ria, other, "Not a fit");
    await expect(makeOffer(ria, other, "25000")).rejects.toThrow("still in the running");
    await expect(withdrawOffer(ria, other)).rejects.toThrow("no offer");
    const hired = (await hireApplicant(boss, applicant)).applicant;
    expect(hired.state).toBe("hired");
    await expect(makeOffer(ria, applicant, "50000")).rejects.toThrow("still in the running");
  });
});
