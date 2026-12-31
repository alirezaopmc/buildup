#!/usr/bin/env bun
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const errors = [];

function walkMarkdownFiles(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (
      entry === "node_modules" ||
      entry === ".git" ||
      entry === ".next" ||
      entry === "dist"
    ) {
      continue;
    }
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      walkMarkdownFiles(full, out);
    } else if (entry.endsWith(".md")) {
      out.push(full);
    }
  }
  return out;
}

function stripFencedCode(markdown) {
  return markdown.replace(/```[\s\S]*?```/g, "");
}

function checkMarkdownLinks() {
  const mdFiles = walkMarkdownFiles(root);
  const linkPattern = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

  for (const file of mdFiles) {
    if (path.basename(file).endsWith("_template.md")) {
      continue;
    }
    const content = stripFencedCode(readFileSync(file, "utf8"));
    let match = linkPattern.exec(content);
    while (match !== null) {
      const rawTarget = match[1];
      if (
        rawTarget.startsWith("http://") ||
        rawTarget.startsWith("https://") ||
        rawTarget.startsWith("mailto:") ||
        rawTarget.startsWith("#") ||
        rawTarget.includes("<") ||
        rawTarget.includes(">")
      ) {
        match = linkPattern.exec(content);
        continue;
      }

      const [targetPath] = rawTarget.split("#");
      if (targetPath.length > 0) {
        const resolved = path.resolve(path.dirname(file), targetPath);
        if (!existsSync(resolved)) {
          const relFile = path.relative(root, file);
          errors.push(`Broken link in ${relFile}: ${rawTarget}`);
        }
      }
      match = linkPattern.exec(content);
    }
  }
}

function checkPrdJson() {
  const prdPath = path.join(root, "docs/product/prd.json");
  if (!existsSync(prdPath)) {
    errors.push("Missing docs/product/prd.json");
    return;
  }

  let prd;
  try {
    prd = JSON.parse(readFileSync(prdPath, "utf8"));
  } catch (err) {
    errors.push(`Invalid JSON in docs/product/prd.json: ${err.message}`);
    return;
  }

  const requiredKeys = [
    "cover",
    "summary",
    "definition",
    "scope",
    "technical_requirements",
    "modules",
    "features",
    "risks",
    "open_questions",
  ];
  for (const key of requiredKeys) {
    if (!(key in prd)) {
      errors.push(`docs/product/prd.json missing required key: ${key}`);
    }
  }

  const moduleIds = new Set();
  for (const mod of prd.modules ?? []) {
    if (!mod.id) {
      errors.push("docs/product/prd.json module missing id");
    } else if (moduleIds.has(mod.id)) {
      errors.push(`docs/product/prd.json duplicate module id: ${mod.id}`);
    } else {
      moduleIds.add(mod.id);
    }
  }

  const featureIds = new Set();
  for (const feat of prd.features ?? []) {
    if (!feat.id) {
      errors.push("docs/product/prd.json feature missing id");
    } else if (featureIds.has(feat.id)) {
      errors.push(`docs/product/prd.json duplicate feature id: ${feat.id}`);
    } else {
      featureIds.add(feat.id);
    }

    if (!moduleIds.has(feat.module_id)) {
      errors.push(
        `docs/product/prd.json feature ${feat.id ?? "(unnamed)"} references unknown module_id: ${feat.module_id}`,
      );
    }

    for (const flow of feat.user_flows ?? []) {
      if (!flow.spec) {
        errors.push(
          `docs/product/prd.json feature ${feat.id} user_flow ${flow.id ?? "(unnamed)"} missing spec path`,
        );
        continue;
      }
      const specPath = path.join(root, flow.spec);
      if (!existsSync(specPath)) {
        errors.push(
          `docs/product/prd.json feature ${feat.id} references missing flow spec: ${flow.spec}`,
        );
      }
    }
  }
}

checkMarkdownLinks();
checkPrdJson();

if (errors.length > 0) {
  for (const err of errors) {
    console.error(`ERROR: ${err}`);
  }
  process.exit(1);
}

console.log("check-docs: OK (links and prd.json valid)");
