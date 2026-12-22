import { FileMemoryStore, type MemoryScope } from "@future-agi/omega-memory";
import * as path from "node:path";
import * as fs from "node:fs";

export interface FixLesson {
  target: string;
  nodeId: string;
  nightId: string;
  cause: string;
  polluters: string[];
  rootCause: string;
  files: string[];
}

export interface RecallQuery {
  nodeId?: string;
  polluters?: string[];
}

const MEMORY_FILE = "investigator-memory.json";

/**
 * Get the memory store for the given state directory.
 * Creates a FileMemoryStore backed by a JSON file.
 */
function getStore(stateDir: string): FileMemoryStore {
  // Ensure state directory exists
  try {
    if (!fs.existsSync(stateDir)) {
      fs.mkdirSync(stateDir, { recursive: true });
    }
  } catch {
    // Ignore
  }
  const filePath = path.join(stateDir, MEMORY_FILE);
  return new FileMemoryStore(filePath);
}

/**
 * Convert stored record to FixLesson format.
 */
function recordToLesson(record: { content: string }): FixLesson | null {
  try {
    const lesson = typeof record.content === "string" ? JSON.parse(record.content) : record.content;
    if (!lesson || typeof lesson !== "object") return null;
    if (!lesson.target || !lesson.nodeId || !lesson.rootCause) return null;
    return lesson as FixLesson;
  } catch {
    return null;
  }
}

/**
 * Remember a fix lesson for future investigations.
 * Uses FileMemoryStore from @future-agi/omega-memory.
 */
export async function rememberFix(
  stateDir: string,
  lesson: FixLesson
): Promise<void> {
  try {
    const store = getStore(stateDir);
    // Store as a record with content = JSON string of the lesson
    // Use workspace scope with workspaceId = target
    await store.put({
      content: JSON.stringify(lesson),
      kind: "lesson",
      scope: "workspace" as MemoryScope,
      workspaceId: lesson.target,
      importance: 0.8,
      tags: ["fix-lesson", lesson.cause, lesson.nodeId],
    });
  } catch {
    // Corrupt or missing file means no memories, never throws
  }
}

/**
 * Recall past fix lessons relevant to the current query.
 * Returns at most 5 lessons, ranked by relevance.
 */
export async function recallFixes(
  stateDir: string,
  target: string,
  query: RecallQuery
): Promise<FixLesson[]> {
  try {
    const store = getStore(stateDir);
    
    // Use list() to get all workspace records, then filter
    // FileMemoryStore.search() requires non-empty text
    const allRecords = await store.list("workspace" as MemoryScope);
    
    // Filter by target (workspaceId) and kind
    const lessons: Array<{ lesson: FixLesson; score: number }> = [];
    for (const record of allRecords) {
      // Check workspaceId matches target
      if (record.workspaceId !== target) continue;
      // Check kind is lesson
      if (record.kind !== "lesson") continue;
      
      const lesson = recordToLesson(record);
      if (lesson && lesson.target === target) {
        let score = 1; // same target
        if (query.nodeId && lesson.nodeId === query.nodeId) score += 3;
        if (query.polluters && query.polluters.some((p) => lesson.polluters.includes(p))) score += 2;
        lessons.push({ lesson, score });
      }
    }
    
    // Sort by score (descending) and return top 5
    lessons.sort((a, b) => b.score - a.score);
    return lessons.slice(0, 5).map((l) => l.lesson);
  } catch {
    // Corrupt or missing file means no memories
    return [];
  }
}
