-- Section and lesson thumbnails: same "g:key" / "u:file" format as Course.thumbnail (src/lib/course-thumbnails.ts)
ALTER TABLE "Section" ADD COLUMN "thumbnail" TEXT;
ALTER TABLE "Lesson" ADD COLUMN "thumbnail" TEXT;
