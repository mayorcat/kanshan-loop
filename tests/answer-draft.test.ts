import { describe, expect, it } from "vitest";
import {
  createAnswerDraft,
  editSection,
  removeCitation,
  toMarkdown,
  type AnswerDraftInput
} from "../src/experience/draft";

function input(overrides: Partial<AnswerDraftInput> = {}): AnswerDraftInput {
  return {
    question: "Blender 里怎样沿轴等距复制？",
    background: "需要一排等间距物体。",
    attempted: "手动复制后位置不准。",
    approach: "按答主做法先复制再锁定轴向。",
    result: "一排物体间距正确。",
    citations: [
      {
        authorDisplay: "@答主",
        url: "https://www.zhihu.com/question/123/answer/456?utm_source=test",
        usedIn: ["result"]
      }
    ],
    ...overrides
  };
}

describe("T13b 回答草稿", () => {
  it("生成固定六段、规范链接与本地状态", () => {
    const draft = createAnswerDraft(input());
    expect(draft.sections.map((section) => section.key)).toEqual([
      "question",
      "background",
      "attempted",
      "approach",
      "result",
      "citations"
    ]);
    expect(draft.status).toBe("local");
    expect(draft.citations[0]?.url).toBe(
      "https://www.zhihu.com/question/123/answer/456"
    );
    expect(draft.disclaimer).toBe("看山整理，请核对后发布");
    expect("publish" in draft).toBe(false);
    expect("comment" in draft).toBe(false);
    expect("message" in draft).toBe(false);
  });

  it("拒绝非 https、缺作者或没有依赖段落的引用", () => {
    expect(() =>
      createAnswerDraft(
        input({
          citations: [
            {
              authorDisplay: "@答主",
              url: "http://www.zhihu.com/question/123/answer/456",
              usedIn: ["result"]
            }
          ]
        })
      )
    ).toThrowError(expect.objectContaining({ code: "INVALID_CITATION" }));
    expect(() =>
      createAnswerDraft(
        input({
          citations: [
            {
              authorDisplay: "",
              url: "https://www.zhihu.com/question/123/answer/456",
              usedIn: ["result"]
            }
          ]
        })
      )
    ).toThrowError(expect.objectContaining({ code: "INVALID_CITATION" }));
    expect(() =>
      createAnswerDraft(
        input({
          citations: [
            {
              authorDisplay: "@答主",
              url: "https://www.zhihu.com/question/123/answer/456",
              usedIn: []
            }
          ]
        })
      )
    ).toThrowError(expect.objectContaining({ code: "INVALID_CITATION" }));
  });

  it("编辑只改目标段落并保留免责声明", () => {
    const draft = createAnswerDraft(input());
    const updated = editSection(draft, "approach", "改为先备份再锁定轴向。");
    expect(updated.sections.find((section) => section.key === "approach")?.text).toBe(
      "改为先备份再锁定轴向。"
    );
    expect(updated.sections.find((section) => section.key === "question")?.text).toBe(
      draft.sections.find((section) => section.key === "question")?.text
    );
    expect(updated.disclaimer).toBe(draft.disclaimer);
    expect(updated.status).toBe("local");
  });

  it("删除引用后依赖段落标待补充，不再作为确定结论", () => {
    const draft = createAnswerDraft(input());
    const citation = draft.citations[0];
    if (!citation) throw new Error("citation missing");
    const updated = removeCitation(draft, citation.citationId);
    expect(updated.citations).toEqual([]);
    const result = updated.sections.find((section) => section.key === "result");
    expect(result?.pending).toBe(true);
    expect(result?.text).toContain("待补充");
    expect(updated.sections.find((section) => section.key === "approach")?.pending).toBe(false);
  });

  it("Markdown 按固定顺序导出，含作者、链接与免责声明", () => {
    const draft = createAnswerDraft(input());
    const markdown = toMarkdown(draft);
    const questionIndex = markdown.indexOf("Blender 里怎样沿轴等距复制");
    const approachIndex = markdown.indexOf("按答主做法先复制再锁定轴向");
    const citationIndex = markdown.indexOf("@答主");
    expect(questionIndex).toBeGreaterThanOrEqual(0);
    expect(approachIndex).toBeGreaterThan(questionIndex);
    expect(citationIndex).toBeGreaterThan(approachIndex);
    expect(markdown).toContain("https://www.zhihu.com/question/123/answer/456");
    expect(markdown).toContain("看山整理，请核对后发布");

    const afterRemoval = toMarkdown(removeCitation(draft, draft.citations[0]?.citationId ?? ""));
    expect(afterRemoval).not.toContain("@答主");
    expect(afterRemoval).toContain("待补充");
  });
});
