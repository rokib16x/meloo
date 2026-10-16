import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSurvey, deleteSurvey, getSurvey, listQuestions, listSurveys, publicPath, saveQuestions, setSurveyOpen, submitResponse, surveyResults, viewPublicSurvey } from "../modules/surveys/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let t: string, boss: Ctx, member: Ctx, nobody: Ctx;
beforeAll(async () => {
  await freshDb();
  t = await newTenant("survey");
  await installModules(t, catalogue, ["surveys"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Surveys Manager"].map(id));
  member = await newUser(t, "mia");
  nobody = await newUser(t, "nobody");
  await setUserRoles(boss, member.userId, [id("Surveys Member")]);
});
afterAll(closePools);

describe("a survey", () => {
  let id: string, link: string;
  it("needs questions before it can be opened, and checks that choices have options", async () => {
    const s = await createSurvey(member, { title: "Lunch feedback" });
    id = s.id;
    link = publicPath(t, s.public_token).replace("/s/", "");
    await expect(setSurveyOpen(member, id, true)).rejects.toThrow(/at least one question/);
    await expect(saveQuestions(member, id, [{ text: "Pick", kind: "choice", options: ["only one"] }])).rejects.toThrow(/at least two options/);
    const qs = await saveQuestions(member, id, [
      { text: "How was it?", kind: "rating", required: true },
      { text: "What did you eat?", kind: "choice", options: ["Rice", "Noodles", "Salad"] },
      { text: "Which sides?", kind: "multi", options: ["Soup", "Fruit", "Tea"] },
      { text: "Any comments?", kind: "text" },
    ]);
    expect(qs.map((q) => [q.seq, q.kind])).toEqual([[1, "rating"], [2, "choice"], [3, "multi"], [4, "text"]]);
    expect(await viewPublicSurvey(link)).toBeNull(); // not open yet
    await setSurveyOpen(member, id, true);
    expect((await viewPublicSurvey(link))!.questions).toHaveLength(4);
  });

  it("takes answers from visitors without an account, checks them, and adds them up", async () => {
    const q = await listQuestions(member, id);
    const [rate, eat, sides, note] = q;
    await submitResponse(link, { [rate!.id]: "5", [eat!.id]: "Rice", [sides!.id]: ["Soup", "Tea"], [note!.id]: "Lovely" }, "Ann");
    await submitResponse(link, { [rate!.id]: "3", [eat!.id]: "Rice", [sides!.id]: ["Tea"] });
    await submitResponse(link, { [rate!.id]: "4", [eat!.id]: "Salad" });
    await expect(submitResponse(link, { [eat!.id]: "Rice" })).rejects.toThrow(/Please answer: How was it/);
    await expect(submitResponse(link, { [rate!.id]: "9" })).rejects.toThrow(/rating from 1 to 5/);
    await expect(submitResponse(link, { [rate!.id]: "3", [eat!.id]: "Pizza" })).rejects.toThrow(/one of the options/);
    await expect(submitResponse(link, { [rate!.id]: "3", [sides!.id]: ["Soup", "Cake"] })).rejects.toThrow(/Choose from the options/);
    await expect(submitResponse(link, {})).rejects.toThrow(/Please answer/);

    const r = await surveyResults(member, id);
    expect(r.responses).toBe(3);
    const [rr, ee, ss, nn] = r.results;
    expect(rr).toMatchObject({ answered: 3, average: "4.00" });
    expect(rr!.counts.map((c) => c.count)).toEqual([0, 0, 1, 1, 1]);
    expect(ee!.counts).toEqual([{ label: "Rice", count: 2 }, { label: "Noodles", count: 0 }, { label: "Salad", count: 1 }]);
    expect(ss!.counts).toEqual([{ label: "Soup", count: 1 }, { label: "Fruit", count: 0 }, { label: "Tea", count: 2 }]);
    expect(nn!.texts.map((x) => [x.value, x.respondent])).toEqual([["Lovely", "Ann"]]);
    expect((await listSurveys(member))[0]).toMatchObject({ questions: 4, responses: 3, is_open: true });
  });

  it("freezes its questions once answered, refuses answers when closed or for a wrong link", async () => {
    await expect(saveQuestions(member, id, [{ text: "New", kind: "text" }])).rejects.toThrow(/already has answers/);
    await setSurveyOpen(member, id, false);
    const [rate] = await listQuestions(member, id);
    await expect(submitResponse(link, { [rate!.id]: "5" })).rejects.toThrow(/isn't open/);
    expect(await viewPublicSurvey(link)).toBeNull();
    expect(await viewPublicSurvey("nonsense")).toBeNull();
    await expect(submitResponse(`${t}.wrong`, {})).rejects.toThrow(/isn't open/);
  });

  it("is deleted only by managers, and refused to people without the app", async () => {
    await expect(deleteSurvey(member, id)).rejects.toBeInstanceOf(ForbiddenError);
    await deleteSurvey(boss, id);
    await expect(getSurvey(boss, id)).rejects.toThrow(/doesn't exist/);
    await expect(listSurveys(nobody)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createSurvey(nobody, { title: "x" })).rejects.toBeInstanceOf(ForbiddenError);
  });
});
