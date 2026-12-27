import { createPrismaClient } from "../src/database.js";

export async function seedDefaultStory(prisma) {
  const existingStories = await prisma.story.count();
  if (existingStories > 0) {
    return null;
  }

  return prisma.$transaction(async (tx) => {
    const story = await tx.story.create({
      data: {
        title: "The Lantern of the Old Mill",
        summary:
          "A short medieval adventure: track a goblin band to the Old Mill, choose your approach, and reach one of two endings.",
        published: false,
      },
    });

    const tavern = await tx.scene.create({
      data: {
        storyId: story.id,
        title: "The Rusty Flagon",
        body: 'Rain batters the tavern shutters as a hooded miller slides a parchment across the oak table: "Goblins have seized the Old Mill and taken my brass lantern. Recover it, and twenty gold pieces are yours."',
      },
    });

    const woods = await tx.scene.create({
      data: {
        storyId: story.id,
        title: "The Whispering Woods",
        body: "Moonlight filters through twisted pines. Beside a mossy cairn, a goblin scout snores next to an unguarded trail leading behind the mill.",
      },
    });

    const gate = await tx.scene.create({
      data: {
        storyId: story.id,
        title: "The Mill Gate",
        body: "Two goblin sentries argue beside a flickering brazier. The heavy oak door is barred, though a wooden crate sits beneath an open cellar window.",
      },
    });

    const cellar = await tx.scene.create({
      data: {
        storyId: story.id,
        title: "The Mill Cellar",
        body: "Flour sacks line the shadowy cellar. The miller's brass lantern sits on a wooden shelf, still warm, just as heavy footsteps clatter down the stairs above.",
      },
    });

    const victory = await tx.scene.create({
      data: {
        storyId: story.id,
        title: "A Hero's Reward",
        body: "You slip back into the rain-slicked village with the brass lantern intact. At dawn, the grateful miller counts twenty shining gold pieces into your palm.",
        isEnding: true,
      },
    });

    const retreat = await tx.scene.create({
      data: {
        storyId: story.id,
        title: "Outnumbered at Dawn",
        body: "Steel rings in the dark as more goblins pour from the loft. Wounded but alive, you retreat to the tavern to catch your breath and plan another attempt.",
        isEnding: true,
      },
    });

    await tx.choice.createMany({
      data: [
        {
          sourceSceneId: tavern.id,
          targetSceneId: woods.id,
          text: "Take the forest path under cover of darkness.",
        },
        {
          sourceSceneId: tavern.id,
          targetSceneId: gate.id,
          text: "March straight up the road to the mill gate.",
        },
        {
          sourceSceneId: woods.id,
          targetSceneId: cellar.id,
          text: "Slip past the sleeping scout to the cellar door.",
        },
        {
          sourceSceneId: woods.id,
          targetSceneId: retreat.id,
          text: "Draw your shortsword and ambush the scout.",
        },
        {
          sourceSceneId: gate.id,
          targetSceneId: cellar.id,
          text: "Climb the crate and drop into the cellar.",
        },
        {
          sourceSceneId: gate.id,
          targetSceneId: retreat.id,
          text: "Charge the sentries with a battle cry.",
        },
        {
          sourceSceneId: cellar.id,
          targetSceneId: victory.id,
          text: "Snatch the lantern and vanish into the night.",
        },
        {
          sourceSceneId: cellar.id,
          targetSceneId: retreat.id,
          text: "Stand your ground against the goblin boss.",
        },
      ],
    });

    return tx.story.update({
      where: { id: story.id },
      data: {
        startSceneId: tavern.id,
        published: true,
      },
    });
  });
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/"));
if (isMain) {
  const prisma = createPrismaClient();
  try {
    const seeded = await seedDefaultStory(prisma);
    if (seeded) {
      console.log(`Seeded sample story: "${seeded.title}" (id ${seeded.id}).`);
    } else {
      console.log("Database already contains stories; skipping sample seed.");
    }
  } finally {
    await prisma.$disconnect();
  }
}
