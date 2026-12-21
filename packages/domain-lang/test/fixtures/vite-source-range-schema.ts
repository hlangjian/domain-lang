import { defineBoundary, defineModule, defineProgram, model, scalar } from "domain-lang";

const Broken = model("Broken", {
  value: scalar("notARealType" as never),
});

const broken = defineModule({ name: "broken", declarations: [Broken] });
const BrokenBoundary = defineBoundary({ name: "demo", modules: [broken] });

export const program = defineProgram([BrokenBoundary]);
