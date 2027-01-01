import { useEffect, useRef, useState, type ChangeEvent } from 'react';

import type { WordWarpDocument } from '../model/types';
import { listSavedProjects, type SavedProjectSummary } from '../persistence/database';

interface ProjectsDialogProps {
  document: WordWarpDocument;
  onClose: () => void;
  onRename: (name: string) => Promise<void>;
  onNewProject: () => Promise<void>;
  onOpenProject: (id: string) => Promise<void>;
  onDuplicateProject: (id: string) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
  onSaveFile: () => string;
  onOpenFile: (file: File) => Promise<void>;
}

type ListState =
  | { status: 'loading' }
  | { status: 'ready'; projects: SavedProjectSummary[] }
  | { status: 'error'; message: string };

export function ProjectsDialog({
  document,
  onClose,
  onRename,
  onNewProject,
  onOpenProject,
  onDuplicateProject,
  onDeleteProject,
  onSaveFile,
  onOpenFile,
}: ProjectsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const renameInFlight = useRef<Promise<boolean> | null>(null);
  const [list, setList] = useState<ListState>({ status: 'loading' });
  const [listVersion, setListVersion] = useState(0);
  const [nameSource, setNameSource] = useState({ id: document.id, name: document.name });
  const [nameDraft, setNameDraft] = useState(document.name);
  const [busy, setBusy] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  if (nameSource.id !== document.id || nameSource.name !== document.name) {
    setNameSource({ id: document.id, name: document.name });
    setNameDraft(document.name);
  }

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void listSavedProjects().then(
      (projects) => {
        if (!cancelled) setList({ status: 'ready', projects });
      },
      (error: unknown) => {
        if (!cancelled) {
          setList({
            status: 'error',
            message: error instanceof Error ? error.message : 'Could not load saved projects.',
          });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [listVersion]);

  const refreshList = () => {
    setList({ status: 'loading' });
    setListVersion((version) => version + 1);
  };

  const finishClose = () => {
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
    onClose();
  };

  const commitName = async (): Promise<boolean> => {
    if (renameInFlight.current) return renameInFlight.current;
    const trimmed = nameDraft.trim();
    if (!trimmed) {
      setNameDraft(document.name);
      return true;
    }
    if (trimmed === document.name) {
      if (nameDraft !== trimmed) setNameDraft(trimmed);
      return true;
    }
    const operation = (async () => {
      setActionError(null);
      try {
        await onRename(trimmed);
        setNameDraft(trimmed);
        refreshList();
        return true;
      } catch (error) {
        setActionError(errorMessage(error, 'Could not rename this project.'));
        return false;
      }
    })();
    renameInFlight.current = operation;
    try {
      return await operation;
    } finally {
      renameInFlight.current = null;
    }
  };

  const requestClose = async () => {
    // Closing now would hide the message when the running action fails.
    if (busy) return;
    if (!(await commitName())) return;
    finishClose();
  };

  const runClosingAction = async (label: string, action: () => Promise<void>) => {
    if (!(await commitName())) return;
    setActionError(null);
    setStatus(null);
    setBusy(label);
    try {
      await action();
      finishClose();
    } catch (error) {
      setActionError(errorMessage(error, 'This action could not be completed.'));
    } finally {
      setBusy(null);
    }
  };

  const saveFile = async () => {
    if (!(await commitName())) return;
    setActionError(null);
    setStatus(null);
    setBusy('save-file');
    try {
      setStatus(`Saved ${onSaveFile()}.`);
    } catch (error) {
      setActionError(errorMessage(error, 'Could not save this file.'));
    } finally {
      setBusy(null);
    }
  };

  const openProject = async (project: SavedProjectSummary) => {
    await runClosingAction(`open:${project.id}`, () => onOpenProject(project.id));
  };

  const duplicateProject = async (project: SavedProjectSummary) => {
    await runClosingAction(`duplicate:${project.id}`, () => onDuplicateProject(project.id));
  };

  const confirmDelete = async (project: SavedProjectSummary) => {
    if (!(await commitName())) return;
    setActionError(null);
    setStatus(null);
    setBusy(`delete:${project.id}`);
    try {
      await onDeleteProject(project.id);
      setPendingDelete(null);
      if (project.id === document.id) finishClose();
      else refreshList();
    } catch (error) {
      setActionError(errorMessage(error, 'Could not delete this project.'));
    } finally {
      setBusy(null);
    }
  };

  const chooseFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!(await commitName())) return;
    setActionError(null);
    setStatus(null);
    setBusy('open-file');
    try {
      await onOpenFile(file);
      finishClose();
    } catch (error) {
      setActionError(errorMessage(error, 'Could not open that file.'));
    } finally {
      setBusy(null);
    }
  };

  const disabled = busy !== null;

  return (
    <dialog
      ref={dialogRef}
      className="projects-dialog"
      aria-labelledby="projects-title"
      onCancel={(event) => {
        event.preventDefault();
        void requestClose();
      }}
      // A browser may close the dialog on a second Escape without asking.
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) void requestClose();
      }}
    >
      <div className="projects-dialog-inner">
        <header className="projects-dialog-header">
          <h2 id="projects-title">Projects</h2>
          <button
            className="orb orb-sm orb-aqua"
            type="button"
            disabled={disabled}
            onClick={() => void requestClose()}
          >Done</button>
        </header>

        <div className="projects-dialog-body">
          <section className="projects-section" aria-labelledby="projects-current-title">
            <h3 id="projects-current-title">Current project</h3>
            <label className="project-name-field">
              <span>Project name</span>
              <input
                className="jelly-field"
                type="text"
                value={nameDraft}
                disabled={disabled}
                onChange={(event) => setNameDraft(event.target.value)}
                onBlur={() => void commitName()}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return;
                  event.preventDefault();
                  event.currentTarget.blur();
                }}
              />
            </label>
            <p className="project-hint">
              Files save as .wordwarp and open here or in the desktop apps.
            </p>
            <div className="project-actions">
              <button
                className="orb orb-sm orb-lime"
                type="button"
                disabled={disabled}
                onClick={() => void runClosingAction('new', onNewProject)}
              >New project</button>
              <button
                className="orb orb-sm orb-aqua"
                type="button"
                disabled={disabled}
                onClick={() => void saveFile()}
              >Save file</button>
              <button
                className="orb orb-sm orb-grape"
                type="button"
                disabled={disabled}
                onClick={() => {
                  setActionError(null);
                  setStatus(null);
                  fileInputRef.current?.click();
                }}
              >Open file</button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".wordwarp,.json,application/json"
                hidden
                onChange={(event) => void chooseFile(event)}
              />
            </div>
            {status && <p className="project-status" role="status">{status}</p>}
            {actionError && <p className="project-error" role="alert">{actionError}</p>}
          </section>

          <section className="projects-section" aria-labelledby="projects-saved-title">
            <div className="projects-section-heading">
              <h3 id="projects-saved-title">Saved on this device</h3>
              {list.status === 'ready' && <span className="project-count">{list.projects.length}</span>}
            </div>
            {list.status === 'loading' && <p className="project-empty" role="status">Loading saved projects...</p>}
            {list.status === 'error' && (
              <div className="project-error" role="alert">
                <p>{list.message}</p>
                <button className="orb orb-xs orb-aqua" type="button" onClick={refreshList}>Retry</button>
              </div>
            )}
            {list.status === 'ready' && list.projects.length === 0 && (
              <p className="project-empty">No saved projects yet. Changes save here automatically while you work.</p>
            )}
            {list.status === 'ready' && list.projects.length > 0 && (
              <ul className="project-list">
                {list.projects.map((project) => {
                  const isCurrent = project.id === document.id;
                  const details = project.damaged
                    ? 'Damaged and cannot be opened'
                    : `${project.elementCount} ${project.elementCount === 1 ? 'layer' : 'layers'} · ${describeModified(project.modified)}`;
                  if (pendingDelete === project.id) {
                    return (
                      <li className="project-row is-confirming" key={project.id}>
                        <div className="project-confirm" role="group" aria-label={`Delete ${project.name}`}>
                          <p>Delete "{project.name}"? This can't be undone.</p>
                          <div className="project-row-actions">
                            <button
                              className="orb orb-xs orb-cherry"
                              type="button"
                              disabled={disabled}
                              onClick={() => void confirmDelete(project)}
                            >Delete project</button>
                            <button
                              className="orb orb-xs orb-aqua"
                              type="button"
                              disabled={disabled}
                              onClick={() => setPendingDelete(null)}
                            >Keep</button>
                          </div>
                        </div>
                      </li>
                    );
                  }
                  return (
                    <li className={`project-row${isCurrent ? ' is-current' : ''}`} key={project.id}>
                      {isCurrent ? (
                        <div className="project-open is-current" aria-current="true">
                          <strong>{project.name}</strong>
                          <small>{details}</small>
                        </div>
                      ) : (
                        <button
                          className="project-open"
                          type="button"
                          disabled={project.damaged || disabled}
                          onClick={() => void openProject(project)}
                        >
                          <strong>{project.name}</strong>
                          <small>{details}</small>
                        </button>
                      )}
                      <div className="project-row-actions">
                        {isCurrent && <span className="project-current-tag">Open now</span>}
                        {!project.damaged && (
                          <button
                            className="orb orb-xs orb-aqua"
                            type="button"
                            disabled={disabled}
                            aria-label={`Duplicate ${project.name}`}
                            onClick={() => void duplicateProject(project)}
                          >Duplicate</button>
                        )}
                        <button
                          className="orb orb-xs orb-cherry"
                          type="button"
                          disabled={disabled}
                          aria-label={`Delete ${project.name}`}
                          onClick={() => {
                            setActionError(null);
                            setPendingDelete(project.id);
                          }}
                        >Delete</button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>
    </dialog>
  );
}

function describeModified(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'date unavailable';
  return `Edited ${date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
