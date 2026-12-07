-- CreateTable
CREATE TABLE "Story" ( -- store authored stories
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "published" BOOLEAN NOT NULL DEFAULT false, -- keep new stories unpublished
    "startSceneId" INTEGER, -- store an optional start scene
    CONSTRAINT "Story_startSceneId_fkey" FOREIGN KEY ("startSceneId") REFERENCES "Scene" ("id") ON DELETE SET NULL ON UPDATE CASCADE -- clear deleted start scenes
);

-- CreateTable
CREATE TABLE "Scene" ( -- store story scenes
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "storyId" INTEGER NOT NULL, -- link each scene to its story
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "isEnding" BOOLEAN NOT NULL DEFAULT false, -- mark ending scenes
    CONSTRAINT "Scene_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "Story" ("id") ON DELETE CASCADE ON UPDATE CASCADE -- delete scenes with their story
);

-- CreateTable
CREATE TABLE "Choice" ( -- store scene transitions
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "text" TEXT NOT NULL,
    "sourceSceneId" INTEGER NOT NULL, -- scene the choice leaves
    "targetSceneId" INTEGER NOT NULL, -- scene the choice enters
    CONSTRAINT "Choice_sourceSceneId_fkey" FOREIGN KEY ("sourceSceneId") REFERENCES "Scene" ("id") ON DELETE CASCADE ON UPDATE CASCADE, -- delete choices with their source
    CONSTRAINT "Choice_targetSceneId_fkey" FOREIGN KEY ("targetSceneId") REFERENCES "Scene" ("id") ON DELETE CASCADE ON UPDATE CASCADE -- delete choices with their target
);
