import type {
  Finding,
  GraphEdge,
  GraphNode,
  Instruction,
  InstructionFileSummary,
  RepositoryGraph,
} from "@ghostcheck/shared";
import { basename, dirname, normalizeInstructionText, shortHash } from "@ghostcheck/core";
import { findFrameworkById } from "./catalog.js";
import { normalizeDepName, type AnalysisContext } from "./facts.js";

export interface GraphInput {
  ctx: AnalysisContext;
  instructionFiles: InstructionFileSummary[];
  instructions: Instruction[];
  findings: Finding[];
}

const MAX_NODES = 450;
const MAX_EDGES = 900;
const MAX_COMMAND_NODES = 40;
const MAX_DOC_PATH_NODES = 60;
const MAX_DEPENDENCY_NODES = 90;
const MAX_CONFIG_NODES = 30;
const MAX_DIRECTORY_NODES = 60;
const MAX_TOOL_EDGES_PER_FILE = 24;

const MISSING_RULES = new Set(["path-missing", "missing-config", "removed-component"]);

function normalizeDocPath(token: string): string {
  return token
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/\/+$/, "")
    .replace(/\/+/g, "/");
}

export function buildRepositoryGraph(input: GraphInput): RepositoryGraph {
  const { ctx, instructionFiles, instructions, findings } = input;
  const { facts, repo } = ctx;
  const nodes: GraphNode[] = [];
  const nodeIds = new Set<string>();
  const edges: GraphEdge[] = [];
  const edgeIds = new Set<string>();

  const addNode = (node: GraphNode): boolean => {
    if (nodeIds.has(node.id)) return true;
    if (nodes.length >= MAX_NODES) return false;
    nodeIds.add(node.id);
    nodes.push(node);
    return true;
  };
  const addEdge = (source: string, target: string, type: GraphEdge["type"], label?: string): void => {
    if (edges.length >= MAX_EDGES) return;
    if (!nodeIds.has(source) || !nodeIds.has(target)) return;
    const id = `e-${shortHash([source, target, type, label ?? ""].join("|"), 12)}`;
    if (edgeIds.has(id)) return;
    edgeIds.add(id);
    const edge: GraphEdge = { id, source, target, type };
    if (label) edge.label = label;
    edges.push(edge);
  };

  // ---------------------------------------------------------- directories
  const allPaths = repo.files.map((file) => file.path);
  const directoryCandidates = new Set<string>();
  for (const path of instructionFiles.map((file) => file.path)) {
    const dir = dirname(path);
    if (dir) directoryCandidates.add(dir);
  }
  for (const manifest of facts.manifests) {
    const dir = dirname(manifest.path);
    if (dir) directoryCandidates.add(dir);
  }
  for (const dir of facts.sourceDirs) {
    if (dir.path && dir.path !== ".") directoryCandidates.add(dir.path);
  }
  for (const path of allPaths) {
    const first = path.split("/")[0];
    if (first && path.includes("/")) directoryCandidates.add(first ?? "");
  }
  const sortedDirs = Array.from(directoryCandidates)
    .filter(Boolean)
    .sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b))
    .slice(0, MAX_DIRECTORY_NODES);
  const directoryIds = new Map<string, string>();
  for (const dir of sortedDirs) {
    const id = `dir:${dir}`;
    directoryIds.set(dir, id);
    addNode({ id, type: "directory", label: `${dir}/`, path: dir, group: "directory" });
  }
  const nearestDirectoryId = (filePath: string): string | null => {
    let dir = dirname(filePath);
    while (dir) {
      const id = directoryIds.get(dir);
      if (id) return id;
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
    return null;
  };

  // ------------------------------------------------------ instruction files
  for (const file of instructionFiles) {
    addNode({
      id: `file:${file.path}`,
      type: "instruction_file",
      label: basename(file.path),
      path: file.path,
      group: file.kind,
    });
  }

  // ------------------------------------------------------------- manifests
  for (const manifest of facts.manifests) {
    addNode({
      id: `manifest:${manifest.path}`,
      type: "manifest",
      label: basename(manifest.path),
      path: manifest.path,
      group: manifest.ecosystem,
    });
  }

  // --------------------------------------------------------------- configs
  const instructionPathSet = new Set(instructionFiles.map((file) => file.path));
  for (const configPath of facts.configFiles.filter((path) => !instructionPathSet.has(path)).slice(0, MAX_CONFIG_NODES)) {
    addNode({ id: `config:${configPath}`, type: "config_file", label: basename(configPath), path: configPath, group: "config" });
  }

  // ------------------------------------------------------------ frameworks
  for (const framework of facts.frameworks) {
    const label = findFrameworkById(framework.name)?.label ?? framework.name;
    addNode({ id: `framework:${framework.name}`, type: "framework", label, group: "framework" });
  }

  // ----------------------------------------------------------- build tools
  for (const tool of facts.buildTools) {
    addNode({ id: `tool:${tool.name}`, type: "build_tool", label: tool.name, group: "tooling" });
  }

  // -------------------------------------------------------- package managers
  for (const pm of facts.packageManagers) {
    addNode({ id: `pm:${pm.name}`, type: "package_manager", label: pm.name, group: "tooling" });
  }

  // ------------------------------------------------------------ dependencies
  const depNodeByKey = new Map<string, string>();
  const sortedDeps = [...facts.dependencies].sort(
    (a, b) => a.ecosystem.localeCompare(b.ecosystem) || a.name.localeCompare(b.name) || a.manifest.localeCompare(b.manifest),
  );
  for (const dep of sortedDeps) {
    const key = `${dep.ecosystem}:${normalizeDepName(dep.name, dep.ecosystem)}`;
    if (depNodeByKey.has(key)) continue;
    if (depNodeByKey.size >= MAX_DEPENDENCY_NODES) break;
    const id = `dep:${key}`;
    depNodeByKey.set(key, id);
    addNode({ id, type: "dependency", label: dep.name, group: dep.ecosystem });
  }
  for (const dep of sortedDeps) {
    const key = `${dep.ecosystem}:${normalizeDepName(dep.name, dep.ecosystem)}`;
    const depId = depNodeByKey.get(key);
    if (!depId) continue;
    const manifestId = `manifest:${dep.manifest}`;
    addEdge(manifestId, depId, "declares", dep.kind);
  }

  // --------------------------------------------------------- framework deps
  for (const framework of facts.frameworks) {
    const definition = findFrameworkById(framework.name);
    if (!definition) continue;
    for (const depName of definition.deps) {
      for (const [key, depId] of depNodeByKey) {
        const [, name] = key.split(":") as [string, string];
        if (name === depName || (framework.name === "spring" && name.startsWith(depName))) {
          addEdge(`framework:${framework.name}`, depId, "uses", depName);
        }
      }
    }
  }

  // ------------------------------------------------------------------ commands
  const commandNodeByKey = new Map<string, string>();
  const commandInstructions: Instruction[] = [];
  for (const instruction of instructions) {
    if (instruction.category !== "command" && instruction.category !== "build" && instruction.category !== "test") continue;
    commandInstructions.push(instruction);
    const key = normalizeInstructionText(instruction.value);
    if (!key || commandNodeByKey.has(key)) continue;
    if (commandNodeByKey.size >= MAX_COMMAND_NODES) continue;
    const id = `cmd:${shortHash(key, 10)}`;
    commandNodeByKey.set(key, id);
    addNode({ id, type: "command", label: instruction.value.slice(0, 80), group: instruction.category });
  }
  for (const instruction of commandInstructions) {
    const key = normalizeInstructionText(instruction.value);
    const commandId = commandNodeByKey.get(key);
    if (commandId) addEdge(`file:${instruction.filePath}`, commandId, "runs", instruction.category);
  }

  // --------------------------------------------------------- documented paths
  const missingAnchors = new Set<string>();
  for (const finding of findings) {
    if (MISSING_RULES.has(finding.ruleId)) missingAnchors.add(`${finding.filePath}:${finding.lineStart}`);
  }
  const docPathNodeByKey = new Map<string, string>();
  const pathInstructions = instructions.filter((instruction) => instruction.category === "path");
  for (const instruction of pathInstructions) {
    const normalized = normalizeDocPath(instruction.value);
    if (!normalized || docPathNodeByKey.has(normalized)) continue;
    if (docPathNodeByKey.size >= MAX_DOC_PATH_NODES) continue;
    const id = `dpath:${shortHash(normalized, 10)}`;
    const missing = missingAnchors.has(`${instruction.filePath}:${instruction.lineStart}`);
    docPathNodeByKey.set(normalized, id);
    addNode({ id, type: "documented_path", label: instruction.value.slice(0, 80), path: normalized, group: missing ? "missing" : "documented", missing });
  }
  for (const instruction of pathInstructions) {
    const normalized = normalizeDocPath(instruction.value);
    const nodeId = docPathNodeByKey.get(normalized);
    if (!nodeId) continue;
    const missing = missingAnchors.has(`${instruction.filePath}:${instruction.lineStart}`);
    addEdge(`file:${instruction.filePath}`, nodeId, missing ? "references" : "documents", missing ? "missing" : "exists");
  }

  // ----------------------------------------------- instruction-file mentions
  const perFileToolEdges = new Map<string, number>();
  const addToolEdge = (filePath: string, targetId: string, type: GraphEdge["type"], label: string): void => {
    const count = perFileToolEdges.get(filePath) ?? 0;
    if (count >= MAX_TOOL_EDGES_PER_FILE) return;
    perFileToolEdges.set(filePath, count + 1);
    addEdge(`file:${filePath}`, targetId, type, label);
  };
  const toolNames = new Set(facts.buildTools.map((tool) => tool.name));
  for (const instruction of instructions) {
    if (instruction.category === "framework") {
      const id = typeof instruction.data?.key === "string" ? instruction.data.key : undefined;
      if (id) addToolEdge(instruction.filePath, `framework:${id}`, "mentions", "framework");
    } else if (instruction.category === "package_manager") {
      const key = typeof instruction.data?.key === "string" ? instruction.data.key : instruction.value.toLowerCase();
      addToolEdge(instruction.filePath, `pm:${key}`, "mentions", "package manager");
    } else if (instruction.category === "command" || instruction.category === "build" || instruction.category === "test") {
      const words = instruction.value.toLowerCase().trim().split(/\s+/);
      const first = (words[0] ?? "").replace(/^\.\//, "");
      const aliases: string[] = [first];
      if (first === "docker" && words[1] === "compose") aliases.push("docker compose");
      if (first === "gradlew" || first === "gradlew.bat") aliases.push("gradle");
      if (first === "mvnw") aliases.push("maven");
      for (const alias of aliases) {
        if (toolNames.has(alias)) addToolEdge(instruction.filePath, `tool:${alias}`, "runs", "build tool");
      }
    }
  }
  for (const file of instructionFiles) {
    const fileId = `file:${file.path}`;
    const dirId = nearestDirectoryId(file.path);
    if (dirId) addEdge(fileId, dirId, "located_in", "instruction");
  }
  for (const manifest of facts.manifests) {
    const dirId = nearestDirectoryId(manifest.path);
    if (dirId) addEdge(`manifest:${manifest.path}`, dirId, "located_in", "manifest");
  }

  return { nodes, edges };
}
