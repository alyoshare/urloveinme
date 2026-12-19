#!/usr/bin/env node
// Script to apply categories:
// 1. Per-slug mappings from categories-config.json
// 2. Global category rules for every post:
//    - 圣周系列 posts also get "Holy Week"
//    - 圣诞系列 posts also get "Christmas"
//    - 遇见圣人 posts also get "Saints"
//    - 我们是这样生活的 posts get renamed to 花絮 and also get "Misc"
//    - Categories also detected from markdown content links like [圣周系列](https://...)

const fs = require('fs');
const path = require('path');

const configPath = path.join(__dirname, 'categories-config.json');
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

const root = 'content/posts';
const mappings = config.mappings || {};

const RULES = [
  { existing: "主日学", add: ["Sunday School"] },
  { existing: "圣周系列", add: ["Holy Week"] },
  { existing: "圣诞系列", add: ["Christmas"] },
  { existing: "遇见圣人", add: ["Saints"] },
  { existing: "我们是这样生活的", replace: ["花絮"], add: ["Misc"] }
];

function yamlQuote(value) {
  if (/^[A-Za-z0-9_][A-Za-z0-9_ .-]*$/.test(value) || /^[一-龥]+$/.test(value)) return value;
  return `"${value.replace(/"/g, '""')}"`;
}

// Parse front matter -> returns {fm: string, body: string, fmLines: string[]}
function parseFM(content) {
  const m = content.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return null;
  return { fm: m[1], body: m[2], fmLines: m[1].split('\n') };
}

// Read categories from front matter lines
function readCatsFromFM(fmLines) {
  const cats = [];
  let inCats = false;
  for (const line of fmLines) {
    if (/^categories:/.test(line)) { inCats = true; continue; }
    if (inCats) {
      if (/^\s+-\s/.test(line)) cats.push(line.replace(/^\s+-\s*/, '').replace(/^["']|["']$/g, '').trim());
      else if (/^\S/.test(line)) { inCats = false; }
    }
  }
  return cats;
}

// All categories from front matter only (content links like [圣周系列](https://...) are hyperlinks, not categories)
function readAllCategories(content) {
  const parsed = parseFM(content);
  if (!parsed) return [];
  return [...new Set(readCatsFromFM(parsed.fmLines))];
}

// Write categories back into front matter
function setCategories(content, categories) {
  const parsed = parseFM(content);
  if (!parsed) throw new Error('No front matter found');
  const { fmLines, body } = parsed;
  const lines = [...fmLines];
  
  let catsIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^categories:/.test(lines[i])) { catsIdx = i; break; }
  }
  
  let endIdx = -1;
  if (catsIdx !== -1) {
    endIdx = catsIdx + 1;
    while (endIdx < lines.length && /^\s+-\s/.test(lines[endIdx])) endIdx++;
  }
  
  const newLines = ['categories:'];
  for (const c of categories) newLines.push(`  - ${yamlQuote(c)}`);
  
  if (catsIdx === -1) {
    let insertAt = 0;
    for (let i = 0; i < lines.length; i++) {
      if (/^[A-Za-z_-]+:/.test(lines[i]) || /^\s+-\s/.test(lines[i])) insertAt = i + 1;
    }
    lines.splice(insertAt, 0, ...newLines);
  } else {
    lines.splice(catsIdx, endIdx - catsIdx, ...newLines);
  }
  
  return '---\n' + lines.join('\n') + '\n---\n' + body;
}

let modifiedCount = 0;

// Collect all index.md files under root
const allFiles = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else allFiles.push(p);
  }
})(root);

for (const f of allFiles) {
  if (!f.endsWith('index.md')) continue;
  const base = path.basename(f);
  if (base.startsWith('_')) continue;
  const slug = path.relative(root, path.dirname(f));
  if (!slug) continue;

  let content = fs.readFileSync(f, 'utf8');
  const originalContent = content;

  // --- Step 1: per-slug mapping from config ---
  if (mappings[slug]) {
    const categories = mappings[slug];
    const newContent = setCategories(content, categories);
    if (newContent !== content) {
      fs.writeFileSync(f, newContent);
      console.log(`✅ [slug] ${slug} -> ${categories.join(', ')}`);
      modifiedCount++;
      content = newContent;
    }
  }

  // --- Step 2: global category rules ---
  const cats = readAllCategories(content);
  let newCats = [...cats];
  let ruleChanged = false;

  for (const rule of RULES) {
    if (!newCats.includes(rule.existing)) continue;

    if (rule.replace) {
      newCats = newCats.filter(c => c !== rule.existing);
      for (const r of rule.replace) if (!newCats.includes(r)) newCats.push(r);
      ruleChanged = true;
    }
    if (rule.add) {
      for (const a of rule.add) {
        if (!newCats.includes(a)) { newCats.push(a); ruleChanged = true; }
      }
    }
  }

  if (ruleChanged) {
    const newContent = setCategories(content, newCats);
    fs.writeFileSync(f, newContent);
    console.log(`✅ [rule] ${slug} -> ${newCats.join(', ')}`);
    modifiedCount++;
  }
}

console.log(`\nDone. Modified ${modifiedCount} file(s).`);