'use client';

import { useState } from 'react';
import { FolderOpen, Plus, Trash2, X } from 'lucide-react';
import IntegratedEditorMapClient from '../../../integrated-editor/IntegratedEditorMapClient';
import {
  MOCK_PROJECTS,
  formatDate,
  type IntegratedEditorProject,
} from '../../../integrated-editor/_lib/mockProjects';

type Props = {
  onClose: () => void;
};

/** 모달 편집기 지도 상태(배경지도 등) 저장 키 접두사 */
const MODAL_PERSIST_NAME = 'map-integrated-editor';

/** 지도 사이드패널 — 통합편집기 프로젝트 목록 (목업). 클릭 시 도형편집기 모달 */
export function IntegratedEditorProjectPanel({ onClose }: Props) {
  const [projects, setProjects] = useState<IntegratedEditorProject[]>(MOCK_PROJECTS);
  const [newTitle, setNewTitle] = useState('');
  const [openProject, setOpenProject] = useState<IntegratedEditorProject | null>(null);

  const handleCreate = () => {
    const title = newTitle.trim();
    if (!title) return;
    const now = new Date().toISOString();
    setProjects((prev) => [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        title,
        description: '',
        layerCount: 0,
        owner: '나',
        createdAt: now,
        updatedAt: now,
      },
      ...prev,
    ]);
    setNewTitle('');
  };

  const handleDelete = (p: IntegratedEditorProject) => {
    if (!window.confirm(`"${p.title}" 프로젝트를 삭제할까요?`)) return;
    setProjects((prev) => prev.filter((x) => x.id !== p.id));
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center border-b px-4">
        <h2 className="text-sm font-semibold">통합편집기 프로젝트</h2>
        <button
          type="button"
          onClick={onClose}
          className="ml-auto rounded p-1 text-muted-foreground hover:bg-muted"
          aria-label="닫기"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <form
        className="flex shrink-0 gap-2 border-b p-3"
        onSubmit={(e) => {
          e.preventDefault();
          handleCreate();
        }}
      >
        <input
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder="새 프로젝트 이름"
          className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm outline-none focus:ring-2 focus:ring-primary/40"
        />
        <button
          type="submit"
          disabled={!newTitle.trim()}
          className="inline-flex h-8 items-center gap-1 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" />
          추가
        </button>
      </form>

      <ul className="min-h-0 flex-1 divide-y overflow-y-auto">
        {projects.length === 0 ? (
          <li className="px-4 py-10 text-center text-sm text-muted-foreground">프로젝트가 없습니다.</li>
        ) : (
          projects.map((p) => (
            <li key={p.id} className="flex items-start gap-2 px-3 py-2.5 hover:bg-muted/50">
              <button
                type="button"
                onClick={() => setOpenProject(p)}
                className="flex min-w-0 flex-1 items-start gap-2 text-left"
              >
                <FolderOpen className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{p.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {p.description || '설명 없음'}
                  </span>
                  <span className="block text-[11px] text-muted-foreground">
                    레이어 {p.layerCount}개 · {p.owner} · {formatDate(p.updatedAt)}
                  </span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => handleDelete(p)}
                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive"
                aria-label={`${p.title} 삭제`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))
        )}
      </ul>

      {openProject ? (
        <div
          className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/40 p-6"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpenProject(null);
          }}
        >
          <div className="flex h-[85vh] w-[90vw] max-w-[1600px] flex-col overflow-hidden rounded-lg bg-background shadow-2xl">
            <div className="flex h-10 shrink-0 items-center border-b px-4">
              <span className="truncate text-sm font-semibold">도형편집기 · {openProject.title}</span>
              <button
                type="button"
                onClick={() => setOpenProject(null)}
                className="ml-auto rounded p-1 text-muted-foreground hover:bg-muted"
                aria-label="닫기"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1">
              <IntegratedEditorMapClient key={openProject.id} projectName={MODAL_PERSIST_NAME} embedded />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
