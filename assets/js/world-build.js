// world-build.js — the real-world build queue: every part of the 3D world moves through
//   1. Concept art (ChatGPT, in Art Studio)  →  2. First 3D build (Claude + Blender)  →  3. Refinement passes, forever.
// Each step produces a ready-to-paste prompt. Prompts for Claude assume this chat's Blender is linked and the
// De Castro OS Bridge add-on (1.2+) is installed. Nothing here touches the world itself; it only writes the briefs.

export const SITE = 'https://decastrosilvarecruiting.github.io/decastro-os/';

const RULES = (names, budget) => [
  names.length === 1
    ? `Build it in my linked Blender as ONE top-level object named "${names[0]}" inside the "DCOS Models" collection (parent the pieces to it).`
    : `Keep these as separate top-level objects inside the "DCOS Models" collection: ${names.map((n) => `"${n}"`).join(', ')}.`,
  'Scale: 1 Blender unit = 1 app unit, about 10 real metres. Z is up.',
  'Colour: a "Col" colour attribute wired straight into the Principled BSDF Base Color, roughness and metallic as plain values. No image textures: the app paints vertex colours, so put the detail in the geometry and the colours.',
  `Keep it under ${budget.toLocaleString('en')} triangles; it runs in a phone browser.`,
  'Leave every path and walking route clear, and nothing tall where the on-foot camera looks at Matthew and Lizzie.',
];
const FINISH = 'Then look at it from above and from a low on-foot angle, fix anything that clips, floats or blocks the walkers, and run the add-on\'s Export + publish. Tell me what you built and what you would improve next.';

/** Refinement passes, used in order, then the last one repeats for as long as you keep going. */
export const PASSES = [
  { title: 'Match the concept art', text: 'Compare the model side by side with the concept art and close the biggest gaps in silhouette, proportions, roof lines and layout. Name the three differences you fixed.' },
  { title: 'Colour and material realism', text: 'Make the colours read as real materials in daylight: weathered whitewash, thatch, stone, timber, foliage and soil, each with subtle variation painted across the vertex colours. Avoid flat single colours and cartoon saturation.' },
  { title: 'Props and life', text: 'Add the small things that make it believable at walking height: fences, benches, pots, lanterns, wheelbarrows, signage, animals or people-scale details that fit this place. Keep the triangle budget.' },
  { title: 'Gameplay and performance check', text: 'Walk the on-foot route around it in your head: is every path clear, is the entrance obvious, does anything stand between the camera and the characters? Then trim any wasted triangles and hidden faces.' },
  { title: 'Fresh eyes', text: 'Look at it as a demanding architect and a game art director would. Propose the three changes that would most raise its realism and charm, make them, and keep everything else as it is.' },
];

/** Every part of the world, in the order it is worth building. art = the Art Studio slot used as the brief. */
export function worldParts(layout) {
  const parts = [
    { key: 'estate', title: 'Franschhoek valley and estate grounds', art: 'title.png', models: ['valley-terrain', 'vineyards', 'oak-trees', 'farm-dam'], budget: 60000,
      where: 'The whole valley around the estate. Rebuild with the add-on\'s "Build Franschhoek estate" button first, then refine those four objects.', props: [] },
    { key: 'manor', title: 'Manor house and wine cellar', art: 'ws-hq.png', models: ['manor', 'wine-cellar'], budget: 6000,
      where: `The farmhouse sits at app position 0, 0, 2.55 (Blender 0, -2.55, 0), front facing Blender -Y; the cellar at the seed store, marker "@vault".`, props: ['dcos_replaces = "vault" on both'] },
  ];
  for (const m of (layout?.markers || []).filter((x) => x.kind === 'module')) {
    const k = m.name.slice(7);
    parts.push({ key: m.name, title: `${m.label || k} building`, art: `ws-${k}.png`, models: [m.name], budget: 3000,
      where: `On the marker "@${m.name}", turned ${Math.round(((m.turn || 0) * 180) / Math.PI)}° about Z, front facing Blender -Y before the turn.`, props: [`dcos_replaces = "${m.name}"`] });
  }
  for (const [theme, who] of [['farm', 'Al Ain Ostrich Farm'], ['atelier', 'DCS Golf atelier'], ['course', 'Wednesday Circuit course'], ['port', 'Global Trend Store trade port'], ['generic', 'any other venture']]) {
    parts.push({ key: `island-${theme}`, title: `${who} island`, art: `island-${theme}.png`, models: [`island-${theme}`], budget: 8000, island: theme,
      where: 'Centred on any "@island-N" marker. It must fit inside a 3.8-unit radius, face the estate centre (Blender -Y in the island\'s own frame), and leave a 1.2-unit-wide clear path from the estate side to the middle. In the Nature Farm each venture sits on a flat square plot with a path in from the lane; your model replaces everything standing on the plot.',
      props: [`dcos_island = "${theme}"`] });
  }
  return parts;
}

/** Where a part stands: 'art' (needs concept art), 'build' (needs its first 3D build), 'refine' (live, refining). */
export function stageOf(part, artStatus, liveModels, state) {
  const built = part.models.every((m) => liveModels.has(m));
  if (built) return { stage: 'refine', pass: state?.pass || 0 };
  if (artStatus !== 'mine') return { stage: 'art' };
  return { stage: 'build' };
}

export function buildPrompt(part, passIndex = -1) {
  const art = `${SITE}assets/art/${part.art}`;
  const head = passIndex < 0
    ? `Build the 3D ${part.title} for my De Castro OS world, so it looks like my concept art.`
    : `Refinement pass ${passIndex + 1} for the ${part.title} in my De Castro OS world: ${PASSES[Math.min(passIndex, PASSES.length - 1)].title}.`;
  const lines = [
    head,
    '',
    `Concept art (my approved look; open it and study it first): ${art}`,
    `Where: ${part.where}`,
  ];
  if (passIndex >= 0) {
    lines.push(`This pass: ${PASSES[Math.min(passIndex, PASSES.length - 1)].text}`);
    lines.push(`Work on the existing ${part.models.map((m) => `"${m}"`).join(', ')} in the DCOS Models collection${part.key === 'estate' ? ' (run "Build Franschhoek estate" first if they are missing)' : ''}.`);
  }
  lines.push('', 'Rules:');
  RULES(part.models, part.budget).forEach((r) => lines.push(`- ${r}`));
  if (part.props.length) lines.push(`- Custom properties on the object: ${part.props.join('; ')}.`);
  if (part.island) lines.push('- Include the ground surface you want (sand, soil, paving) as a thin layer about 0.014 above zero inside the 3.8 radius; flat details on top at 0.02 or higher. No bridge.');
  lines.push('', FINISH);
  return lines.join('\n');
}
