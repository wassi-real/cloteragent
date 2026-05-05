import { ToolRegistry } from "../core/tools.js";
import { fileRead, fileWrite, fileList } from "./file.js";
import { shellRun } from "./shell.js";
import { httpRequest } from "./http.js";
import { webSearch } from "./web.js";
import { memorySave, memorySearch } from "./memory.js";
import { skillCreate, skillSearch } from "./skill.js";
import { taskSchedule } from "./task.js";

/** Build the standard tool registry shipped with CloterAgent. */
export function defaultRegistry(): ToolRegistry {
  const r = new ToolRegistry();
  r.registerAll([
    fileRead,
    fileWrite,
    fileList,
    shellRun,
    httpRequest,
    webSearch,
    memorySave,
    memorySearch,
    skillCreate,
    skillSearch,
    taskSchedule,
  ]);
  return r;
}

export {
  fileRead,
  fileWrite,
  fileList,
  shellRun,
  httpRequest,
  webSearch,
  memorySave,
  memorySearch,
  skillCreate,
  skillSearch,
  taskSchedule,
};
