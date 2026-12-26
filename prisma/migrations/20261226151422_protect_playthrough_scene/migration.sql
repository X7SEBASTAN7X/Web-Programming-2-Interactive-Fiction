-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Playthrough" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "storyId" INTEGER NOT NULL,
    "currentSceneId" INTEGER NOT NULL,
    CONSTRAINT "Playthrough_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "Story" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Playthrough_currentSceneId_fkey" FOREIGN KEY ("currentSceneId") REFERENCES "Scene" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Playthrough" ("currentSceneId", "id", "storyId") SELECT "currentSceneId", "id", "storyId" FROM "Playthrough";
DROP TABLE "Playthrough";
ALTER TABLE "new_Playthrough" RENAME TO "Playthrough";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
