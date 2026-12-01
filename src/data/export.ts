/**
 * Own Town 导出 —— 把楼层/整栋楼打包成 zip
 *
 * 设计要点：
 *   1. **不锁格式**：正文是 .md 原文，元数据是 .json，任何工具都能读
 *   2. **可自查**：meta.json 里带 sha256，解压后能验证附件没被改动
 *   3. **人可读优先**：README.txt 说明这层是什么，不需要懂 JSON 也能看懂
 *   4. 用 fflate 的 deflate，纯 JS、浏览器与 Node 都能跑
 *
 * 对应 CONSTRAINTS.md「用户自己的数据应可以导出，不得被格式锁定」。
 */

import { zipSync, strToU8 } from 'fflate';
import type { Floor, Project, AuditEvent, Attachment } from './types.ts';

/** 路径拼装时要过滤掉文件名里的非法字符（Windows/macOS 都不吃） */
function safeSegment(s: string): string {
  return (
    s
      .replace(/[/\\:*?"<>|]/g, '-')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60) || 'untitled'
  );
}

/** base64 → Uint8Array */
function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** 人读的楼层说明 */
function floorReadme(f: Floor): string {
  const lines = [
    `第 ${f.index} 层：${f.title}`,
    '='.repeat(40),
    '',
    `时间：${f.at}`,
  ];
  if (f.origin) {
    lines.push(`来源：${f.origin.label}`);
    lines.push(`Agent：${f.origin.agent}`);
    if (f.origin.sessionId) lines.push(`会话：${f.origin.sessionId}`);
  } else {
    lines.push('来源：用户手写');
  }
  if (f.evidence?.sourceIds?.length) {
    lines.push(`依据知识源：${f.evidence.sourceIds.join(', ')}`);
  }
  if (f.attachments?.length) {
    lines.push('');
    lines.push(`附件 ${f.attachments.length} 个：`);
    for (const a of f.attachments) {
      lines.push(`  - ${a.name}（${a.bytes} 字节，sha256 ${a.sha256.slice(0, 12)}…）`);
    }
  }
  lines.push('');
  lines.push('-'.repeat(40));
  lines.push('');
  lines.push(f.note);
  lines.push('');
  lines.push('-'.repeat(40));
  lines.push('本文件由 Own Town 导出，格式为纯文本 + Markdown，无任何锁定。');
  return lines.join('\n');
}

/** 把附件塞进 files 表 */
function addAttachments(
  files: Record<string, Uint8Array>,
  prefix: string,
  atts: Attachment[] | undefined,
) {
  if (!atts?.length) return;
  for (const a of atts) {
    // 双保险：导出时再过滤一次名字，防止 store 里有历史脏数据
    const name = safeSegment(a.name);
    files[`${prefix}attachments/${name}`] = b64ToBytes(a.contentBase64);
  }
}

/* ══════════════════════════ 单层导出 ══════════════════════════ */

/** 导出单层楼为 zip 字节。返回的 Uint8Array 可直接给 Blob 下载。 */
export function exportFloorZip(f: Floor, projectName: string): Uint8Array {
  const dir = `floor-${f.index}-${safeSegment(f.title)}/`;
  const files: Record<string, Uint8Array> = {};

  const meta = {
    exportedBy: 'Own Town',
    exportedAt: new Date().toISOString(),
    projectName,
    floor: {
      id: f.id,
      index: f.index,
      title: f.title,
      at: f.at,
      origin: f.origin ?? null,
      evidence: f.evidence ?? null,
      attachments: (f.attachments ?? []).map((a) => ({
        name: a.name,
        bytes: a.bytes,
        sha256: a.sha256,
      })),
    },
  };

  files[`${dir}meta.json`] = strToU8(JSON.stringify(meta, null, 2));
  files[`${dir}note.md`] = strToU8(f.note);
  files[`${dir}README.txt`] = strToU8(floorReadme(f));
  addAttachments(files, dir, f.attachments);

  return zipSync(files, { level: 6 });
}

/* ══════════════════════════ 整栋导出 ══════════════════════════ */

export function exportBuildingZip(
  project: Project,
  audit: AuditEvent[],
): Uint8Array {
  const dir = `own-town-${safeSegment(project.name)}/`;
  const files: Record<string, Uint8Array> = {};

  const meta = {
    exportedBy: 'Own Town',
    exportedAt: new Date().toISOString(),
    protocol: 'owntown.floor/1',
    project: {
      id: project.id,
      name: project.name,
      stage: project.stage,
      startedAt: project.startedAt,
      toppedAt: project.toppedAt,
      floorCount: project.floors.length,
    },
  };

  files[`${dir}project.json`] = strToU8(JSON.stringify(meta, null, 2));
  files[`${dir}audit.json`] = strToU8(JSON.stringify(audit, null, 2));

  for (const f of project.floors) {
    const fdir = `${dir}floors/floor-${String(f.index).padStart(2, '0')}-${safeSegment(f.title)}/`;
    files[`${fdir}note.md`] = strToU8(f.note);
    files[`${fdir}README.txt`] = strToU8(floorReadme(f));
    files[`${fdir}meta.json`] = strToU8(
      JSON.stringify(
        {
          id: f.id,
          index: f.index,
          title: f.title,
          at: f.at,
          origin: f.origin ?? null,
          evidence: f.evidence ?? null,
          attachments: (f.attachments ?? []).map((a) => ({
            name: a.name,
            bytes: a.bytes,
            sha256: a.sha256,
          })),
        },
        null,
        2,
      ),
    );
    addAttachments(files, fdir, f.attachments);
  }

  files[`${dir}README.txt`] = strToU8(
    [
      `${project.name}`,
      '='.repeat(40),
      '',
      `阶段：${project.stage}`,
      `楼层：${project.floors.length} 层`,
      `导出时间：${new Date().toISOString()}`,
      '',
      '目录结构：',
      '  project.json   项目元数据',
      '  audit.json     全部操作审计',
      '  floors/        每层一个目录（note.md 正文 + meta.json 元数据 + 附件）',
      '',
      '所有内容均为纯文本 / Markdown / JSON，不含任何专有格式。',
    ].join('\n'),
  );

  return zipSync(files, { level: 6 });
}

/* ══════════════════════════ 浏览器下载辅助 ══════════════════════════ */

/** 触发浏览器下载。仅在浏览器环境调用。 */
export function downloadZip(bytes: Uint8Array, filename: string): void {
  const blob = new Blob([bytes as BlobPart], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // 给浏览器一点时间发起下载，再回收
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
