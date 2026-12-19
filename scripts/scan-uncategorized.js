#!/usr/bin/env node
// Identify posts that are not categorized (missing categories or containing "Uncategorized").
// Prints the title, date, and a short plain-text excerpt from the body so each post can be classified.
const fs = require('fs');
const path = require('path');

const root = 'content/posts';
const configPath = path.join(__dirname, 'categories-config.json');
const mappings = fs.existsSync(configPath)
  ? JSON.parse(fs.readFileSync(configPath, 'utf8')).mappings || {}
  : {};

function walk(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(p));
    else files.push(p);
  }
  return files;
}

function parseFrontMatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return null;
  return { fm: m[1], body: m[2] };
}

function parseListBlock(fm, key) {
  const lines = fm.split(/\r?\n/);
  const values = [];
  let inBlock = false;
  for (const line of lines) {
    if (new RegExp(`^${key}:`).test(line)) {
      inBlock = true;
      // Support inline arrays such as: categories: ["Foo", "Bar"]
      const inline = line.replace(new RegExp(`^${key}:\\s*`), '').trim();
      if (inline.startsWith('[')) {
        try {
          return JSON.parse(inline.replace(/'/g, '"'));
        } catch {
          // ignore malformed inline list and fall back to block parsing
        }
      }
      continue;
    }
    if (inBlock) {
      const item = line.match(/^\s+-\s*(.*)$/);
      if (item) {
        values.push(item[1].trim().replace(/^["']|["']$/g, ''));
      } else if (/^\S/.test(line)) {
        inBlock = false;
      }
    }
  }
  return values;
}

function plainExcerpt(body, maxLength = 200) {
  return body
    .replace(/<!--more-->/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#>*`_~-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

const files = walk(root).filter((f) => path.basename(f) === 'index.md');
const uncategorized = [];

for (const file of files) {
  // Skip the posts section index (content/posts/index.md), but keep real post
  // folders such as "__休假啦" even though their name starts with an underscore.
  const slug = path.relative(root, path.dirname(file));
  if (!slug || slug === '.') continue;

  const text = fs.readFileSync(file, 'utf8');
  const parsed = parseFrontMatter(text);
  if (!parsed) {
    uncategorized.push({ slug, title: '(no front matter)', date: '', categories: [], excerpt: '' });
    continue;
  }

  const title = (parsed.fm.match(/^title:\s*(.*)$/m) || [])[1]?.replace(/^["']|["']$/g, '') || '';
  const date = (parsed.fm.match(/^date:\s*(.*)$/m) || [])[1]?.trim() || '';
  const categories = parseListBlock(parsed.fm, 'categories');

  // "Uncategorized" is the placeholder used by imported Wix posts. Treat a post as
  // uncategorized if it has no categories, only "Uncategorized", or still includes it.
  const hasRealCategory = categories.some((c) => c && c !== 'Uncategorized');
  if (!hasRealCategory) {
    uncategorized.push({
      slug,
      title,
      date,
      categories,
      excerpt: plainExcerpt(parsed.body, 200),
      suggested: mappings[slug] || null,
    });
  }
}

uncategorized.sort((a, b) => a.date.localeCompare(b.date));

console.log(`Scanned ${files.length} index.md files in ${root}.`);
console.log(`Found ${uncategorized.length} uncategorized post(s).\n`);

for (const p of uncategorized) {
  console.log(`slug:       ${p.slug}`);
  console.log(`title:      ${p.title}`);
  console.log(`date:       ${p.date}`);
  console.log(`categories: ${JSON.stringify(p.categories)}`);
  console.log(`excerpt:    ${p.excerpt}`);
  if (p.suggested) console.log(`suggested:  ${JSON.stringify(p.suggested)}`);
  console.log('---');
}

const unmapped = uncategorized.filter((p) => !p.suggested).map((p) => p.slug);
if (unmapped.length) {
  console.log(`\nNo mapping yet for ${unmapped.length} post(s):`);
  for (const slug of unmapped) console.log(`  - ${slug}`);
}
