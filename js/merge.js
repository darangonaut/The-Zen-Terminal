// PURE HELPERS FOR RECONCILING LOCAL AND CLOUD DATA ON SIGN-IN

// JSON with sorted object keys, so field order (which Firestore doesn't
// preserve) doesn't make identical data look different.
function canonical(value) {
    if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
    if (value && typeof value === 'object') {
        if (typeof value.toMillis === 'function') return String(value.toMillis());
        return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
    }
    return JSON.stringify(value ?? null);
}

export function hasData(data) {
    return (data.tasks?.length || 0) + (data.memos?.length || 0) + (data.archive?.length || 0) > 0;
}

export function dataDiffers(local, cloud) {
    return ['tasks', 'memos', 'archive'].some(
        key => canonical(local[key] || []) !== canonical(cloud[key] || [])
    );
}

const taskKey = t => String(t.text ?? '').trim();
const memoKey = m => (m.id != null ? `id:${m.id}` : `t:${m.timestamp}:${m.text}`);
const archiveKey = t => `${taskKey(t)}|${t.completedAt ?? ''}`;

function unionBy(primary, secondary, keyFn) {
    const seen = new Set(primary.map(keyFn));
    const result = [...primary];
    secondary.forEach(item => {
        const key = keyFn(item);
        if (!seen.has(key)) {
            seen.add(key);
            result.push(item);
        }
    });
    return result;
}

// Union of local and cloud without duplicates. Task IDs are positional
// (re-indexed on every save), so tasks are matched by their text; a task
// done on either side stays done.
export function mergeData(local, cloud) {
    const cloudTasks = (cloud.tasks || []).map(t => ({ ...t }));
    const byText = new Map(cloudTasks.map(t => [taskKey(t), t]));
    const tasks = [...cloudTasks];
    (local.tasks || []).forEach(t => {
        const existing = byText.get(taskKey(t));
        if (existing) {
            if (t.done && !existing.done) {
                existing.done = true;
                if (t.completedAt) existing.completedAt = t.completedAt;
            }
            if ((t.priority || 0) > (existing.priority || 0)) existing.priority = t.priority;
        } else {
            const copy = { ...t };
            byText.set(taskKey(copy), copy);
            tasks.push(copy);
        }
    });
    tasks.forEach((t, i) => { t.id = i + 1; });

    const memos = unionBy(cloud.memos || [], local.memos || [], memoKey);
    let archive = unionBy(cloud.archive || [], local.archive || [], archiveKey);
    if (archive.length > 100) archive = archive.slice(-100);

    return {
        tasks,
        memos,
        archive,
        totalCompleted: Math.max(local.totalCompleted || 0, cloud.totalCompleted || 0)
    };
}
