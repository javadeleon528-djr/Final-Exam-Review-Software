import { useEffect, useMemo, useState } from 'react'
import {
  api, ApiError, type Course, type Exam, type MasteryStatus,
  type Point, type Priority, type ScopeDraft, type ScopeItem,
  type ScopeVersion, type Source,
} from './api'
import './App.css'

type View = 'scope' | 'plan'
type Modal = 'course' | 'source' | 'point' | 'exam' | null
type Connection = 'checking' | 'connected' | 'offline' | 'database-unavailable'
type Notice = { kind: 'success' | 'error'; text: string } | null

const masteryLabels: Record<MasteryStatus, string> = {
  not_started: '尚未学习',
  not_mastered: '尚未掌握',
  basic: '基本掌握',
  mastered: '已掌握',
}

function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'VERSION_CONFLICT') return '内容已在别处更新，请刷新最新内容后重试。'
    if (error.code === 'DUPLICATE_COURSE') return '已有同名课程，请在左侧选择该课程。'
    if (error.code === 'REQUEST_IN_PROGRESS') return '请求仍在处理中，请稍后重试。'
    return error.message
  }
  return '操作未完成，请稍后重试。'
}

function formatDate(value: string): string {
  const [year, month, day] = value.split('-')
  return `${year} 年 ${Number(month)} 月 ${Number(day)} 日`
}

function examDays(value: string): number {
  const [year, month, day] = value.split('-').map(Number)
  const now = new Date()
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((Date.UTC(year, month - 1, day) - today) / 86_400_000)
}

function Dialog({ title, children, onClose, notice }: {
  title: string
  children: React.ReactNode
  onClose: () => void
  notice: Notice
}) {
  return (
    <div className="dialog-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section className="dialog" role="dialog" aria-modal="true" aria-label={title}>
        <div className="dialog-head">
          <div><p className="eyebrow">学习工作台</p><h2>{title}</h2></div>
          <button className="icon-button" type="button" aria-label="关闭" onClick={onClose}>×</button>
        </div>
        {notice?.kind === 'error' && <p className="dialog-error" role="alert">{notice.text}</p>}
        {children}
      </section>
    </div>
  )
}

function App() {
  const [connection, setConnection] = useState<Connection>('checking')
  const [courses, setCourses] = useState<Course[]>([])
  const [courseId, setCourseId] = useState('')
  const [view, setView] = useState<View>('scope')
  const [points, setPoints] = useState<Point[]>([])
  const [sources, setSources] = useState<Source[]>([])
  const [exams, setExams] = useState<Exam[]>([])
  const [examId, setExamId] = useState('')
  const [draft, setDraft] = useState<ScopeDraft | null>(null)
  const [confirmed, setConfirmed] = useState<ScopeVersion | null>(null)
  const [shownVersion, setShownVersion] = useState<ScopeVersion | null>(null)
  const [selections, setSelections] = useState<Record<string, ScopeItem>>({})
  const [draftDirty, setDraftDirty] = useState(false)
  const [loadingCourse, setLoadingCourse] = useState(false)
  const [loadingExam, setLoadingExam] = useState(false)
  const [modal, setModal] = useState<Modal>(null)
  const [notice, setNotice] = useState<Notice>(null)
  const [busy, setBusy] = useState('')
  const [search, setSearch] = useState('')
  const [attempt, setAttempt] = useState(0)

  const [courseName, setCourseName] = useState('')
  const [courseDescription, setCourseDescription] = useState('')
  const [sourceKind, setSourceKind] = useState<'link' | 'note'>('link')
  const [sourceTitle, setSourceTitle] = useState('')
  const [sourceValue, setSourceValue] = useState('')
  const [pointName, setPointName] = useState('')
  const [pointType, setPointType] = useState<'chapter' | 'point'>('point')
  const [pointParent, setPointParent] = useState('')
  const [examName, setExamName] = useState('')
  const [examDate, setExamDate] = useState('')

  const course = courses.find((entry) => entry.id === courseId)
  const exam = exams.find((entry) => entry.id === examId)
  const chapters = points.filter((point) => point.node_type === 'chapter')
  const leafPoints = points.filter((point) => point.node_type === 'point')
  const includedCount = leafPoints.filter((point) => selections[point.id]?.included).length
  const importantCount = leafPoints.filter((point) => selections[point.id]?.included && selections[point.id]?.priority === 'important').length
  const masteredCount = leafPoints.filter((point) => point.self_status === 'mastered').length
  const confirmedMatchesDraft = !!confirmed && !!draft &&
    confirmed.items.length === draft.items.length &&
    confirmed.items.every((item) => draft.items.some((current) =>
      current.point_id === item.point_id && current.included === item.included && current.priority === item.priority))

  const groups = useMemo(() => {
    const normalized = search.trim().toLocaleLowerCase()
    const matches = (point: Point) => !normalized || point.name.toLocaleLowerCase().includes(normalized)
    const grouped = chapters
      .map((chapter) => ({ chapter, children: leafPoints.filter((point) => point.parent_id === chapter.id && matches(point)) }))
      .filter(({ chapter, children }) => !normalized || matches(chapter) || children.length > 0)
    const ungrouped = leafPoints.filter((point) => !point.parent_id && matches(point))
    return { grouped, ungrouped }
  }, [chapters, leafPoints, search])

  useEffect(() => {
    let active = true
    void Promise.allSettled([api.health(), api.courses()]).then(([health, courseResult]) => {
      if (!active) return
      if (health.status === 'fulfilled') setConnection('connected')
      else setConnection(health.reason instanceof ApiError && health.reason.status === 503 ? 'database-unavailable' : 'offline')
      if (courseResult.status === 'fulfilled') {
        setCourses(courseResult.value)
        setLoadingCourse(courseResult.value.length > 0)
        const previous = localStorage.getItem('review.selectedCourse')
        setCourseId((current) => {
          if (courseResult.value.some((entry) => entry.id === current)) return current
          return courseResult.value.find((entry) => entry.id === previous)?.id ?? courseResult.value[0]?.id ?? ''
        })
      } else if (health.status === 'fulfilled') {
        setNotice({ kind: 'error', text: errorText(courseResult.reason) })
      }
    })
    return () => { active = false }
  }, [attempt])

  useEffect(() => {
    if (!courseId) return
    localStorage.setItem('review.selectedCourse', courseId)
    let active = true
    void Promise.all([api.points(courseId), api.sources(courseId), api.exams(courseId)])
      .then(([pointData, sourceData, examData]) => {
        if (!active) return
        setPoints(pointData.points)
        setSources(sourceData)
        setExams(examData)
        setLoadingExam(examData.length > 0)
        setExamId(examData[0]?.id ?? '')
      })
      .catch((error) => { if (active) setNotice({ kind: 'error', text: errorText(error) }) })
      .finally(() => { if (active) setLoadingCourse(false) })
    return () => { active = false }
  }, [courseId, attempt])

  useEffect(() => {
    if (!examId) return
    let active = true
    void Promise.all([
      api.draft(examId),
      api.scope(examId).catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 404) return null
        throw error
      }),
    ]).then(([draftData, confirmedData]) => {
      if (!active) return
      setDraft(draftData)
      setConfirmed(confirmedData)
      setShownVersion(confirmedData)
      setSelections(Object.fromEntries(draftData.items.map((item) => [item.point_id, item])))
    }).catch((error) => { if (active) setNotice({ kind: 'error', text: errorText(error) }) })
      .finally(() => { if (active) setLoadingExam(false) })
    return () => { active = false }
  }, [examId, attempt])

  useEffect(() => {
    if (!draftDirty) return
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      event.preventDefault()
    }
    window.addEventListener('beforeunload', warnBeforeLeaving)
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving)
  }, [draftDirty])

  function refreshAll() {
    if (draftDirty && !window.confirm('考试范围草稿尚未保存，确定丢弃改动并刷新吗？')) return
    setConnection('checking')
    setLoadingCourse(!!courseId)
    setExamId('')
    setDraft(null); setConfirmed(null); setShownVersion(null); setSelections({}); setDraftDirty(false)
    setAttempt((value) => value + 1)
  }

  function selectCourse(id: string) {
    if (draftDirty && !window.confirm('考试范围草稿尚未保存，确定切换课程吗？')) return
    if (id === courseId) return
    setNotice(null)
    setLoadingCourse(true)
    setPoints([]); setSources([]); setExams([]); setExamId('')
    setDraft(null); setConfirmed(null); setShownVersion(null); setSelections({}); setDraftDirty(false)
    setCourseId(id)
    setView('scope')
  }

  function selectExam(id: string) {
    if (draftDirty && !window.confirm('考试范围草稿尚未保存，确定切换考试吗？')) return
    if (id === examId) return
    setNotice(null)
    setLoadingExam(true)
    setDraft(null); setConfirmed(null); setShownVersion(null); setSelections({}); setDraftDirty(false)
    setExamId(id)
  }

  async function runAction<T>(name: string, operation: () => Promise<T>, onSuccess: (value: T) => void, successText: string) {
    if (busy) return
    setBusy(name)
    setNotice(null)
    try {
      const result = await operation()
      onSuccess(result)
      setNotice({ kind: 'success', text: successText })
    } catch (error) {
      setNotice({ kind: 'error', text: errorText(error) })
    } finally {
      setBusy('')
    }
  }

  function setScopeItem(pointId: string, patch: Partial<ScopeItem>) {
    setSelections((previous) => {
      const current = previous[pointId] ?? { point_id: pointId, included: false, priority: 'normal' as Priority }
      return { ...previous, [pointId]: { ...current, ...patch } }
    })
    setDraftDirty(true)
  }

  function setChapterIncluded(chapterId: string, included: boolean) {
    setSelections((previous) => {
      const next = { ...previous }
      for (const point of leafPoints.filter((entry) => entry.parent_id === chapterId)) {
        next[point.id] = { point_id: point.id, included, priority: previous[point.id]?.priority ?? 'normal' }
      }
      return next
    })
    setDraftDirty(true)
  }

  function submitCourse(event: React.FormEvent) {
    event.preventDefault()
    void runAction('course', () => api.createCourse(courseName.trim(), courseDescription.trim()), (created) => {
      setCourses((previous) => [...previous, created])
      setLoadingCourse(true)
      setPoints([]); setSources([]); setExams([]); setExamId('')
      setDraft(null); setConfirmed(null); setShownVersion(null); setSelections({}); setDraftDirty(false)
      setCourseId(created.id)
      setCourseName(''); setCourseDescription(''); setModal(null)
    }, '课程已创建。现在可以添加资料或设置考试范围。')
  }

  function submitSource(event: React.FormEvent) {
    event.preventDefault()
    if (!courseId) return
    const body = sourceKind === 'link'
      ? { kind: 'link' as const, title: sourceTitle.trim(), uri: sourceValue.trim() }
      : { kind: 'note' as const, title: sourceTitle.trim(), note_text: sourceValue }
    void runAction('source', () => api.createSource(courseId, body), (created) => {
      setSources((previous) => [...previous, created])
      setSourceTitle(''); setSourceValue(''); setModal(null)
    }, '资料来源已保存。')
  }

  function submitPoint(event: React.FormEvent) {
    event.preventDefault()
    if (!courseId) return
    void runAction('point', () => api.createPoint(courseId, {
      name: pointName.trim(), node_type: pointType, parent_id: pointType === 'point' ? pointParent || null : null,
    }), (created) => {
      setPoints((previous) => [...previous, created])
      setPointName(''); setPointParent(''); setModal(null)
    }, pointType === 'chapter' ? '章节已添加。' : '知识点已添加。')
  }

  function submitExam(event: React.FormEvent) {
    event.preventDefault()
    if (!courseId) return
    void runAction('exam', () => api.createExam(courseId, examName.trim(), examDate), (created) => {
      setExams((previous) => [...previous, created])
      setLoadingExam(true)
      setDraft(null); setConfirmed(null); setShownVersion(null); setSelections({}); setDraftDirty(false)
      setExamId(created.id)
      setExamName(''); setExamDate(''); setModal(null)
    }, '考试已创建，可以选择本次考点。')
  }

  function updateMastery(point: Point, status: MasteryStatus) {
    if (point.version === null) return
    void runAction(`mastery-${point.id}`, () => api.updateMastery(point.id, status, point.version!), (updated) => {
      setPoints((previous) => previous.map((entry) => entry.id === point.id ? updated : entry))
    }, '掌握状态已保存。')
  }

  function saveDraft() {
    if (!examId || !draft) return
    const items = leafPoints.map((point) => selections[point.id] ?? {
      point_id: point.id, included: false, priority: 'normal' as Priority,
    })
    void runAction('draft', () => api.saveDraft(examId, draft.draft_version, items), (saved) => {
      setDraft(saved)
      setSelections(Object.fromEntries(saved.items.map((item) => [item.point_id, item])))
      setDraftDirty(false)
    }, '考试范围草稿已保存。')
  }

  function confirmScope() {
    if (!examId || !draft || draftDirty || confirmedMatchesDraft) return
    if (draft.included_count === 0) {
      setNotice({ kind: 'error', text: '请先选择至少一个考点并保存草稿。' })
      return
    }
    void runAction('confirm', () => api.confirmScope(examId, draft.draft_version), (version) => {
      setConfirmed(version)
      setShownVersion(version)
    }, '考试范围已确认，历史版本会保留。')
  }

  function showVersion(version: number) {
    if (!examId || !confirmed) return
    if (version === confirmed.scope_version) {
      setShownVersion(confirmed)
      return
    }
    void runAction('history', () => api.scope(examId, version), setShownVersion, `正在查看第 ${version} 版考试范围。`)
  }

  function renderPoint(point: Point) {
    const item = selections[point.id]
    const included = item?.included ?? false
    return (
      <div className="point-row" key={point.id}>
        <label className="point-check">
          {examId && <input type="checkbox" checked={included} disabled={loadingExam}
            onChange={(event) => setScopeItem(point.id, { included: event.target.checked })}
            aria-label={`${point.name}纳入本次考试`} />}
          <span className="point-name">{point.name}</span>
        </label>
        <div className="point-controls">
          {examId && <span className={`scope-tag ${included ? 'included' : ''}`}>{included ? '本次考' : '本次不考'}</span>}
          {examId && included && <button type="button" className={`priority-button ${item?.priority === 'important' ? 'important' : ''}`}
            onClick={() => setScopeItem(point.id, { priority: item?.priority === 'important' ? 'normal' : 'important' })}>
            {item?.priority === 'important' ? '★ 重点' : '☆ 标为重点'}
          </button>}
          <label className="mastery-field">
            <span>我的掌握</span>
            <select value={point.self_status ?? 'not_started'} disabled={busy === `mastery-${point.id}`}
              onChange={(event) => updateMastery(point, event.target.value as MasteryStatus)}>
              {Object.entries(masteryLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </div>
        {point.ai_status && <div className="ai-hint">AI 建议：{masteryLabels[point.ai_status]} · 不会覆盖你的自评</div>}
      </div>
    )
  }

  const days = exam ? examDays(exam.exam_date) : null

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark">期</div><div><strong>期末复习</strong><small>AI 学习工作台</small></div></div>
        <button className="create-course" type="button" onClick={() => setModal('course')}><span>＋</span> 创建课程</button>

        <div className="sidebar-section-label">学习空间</div>
        <button className={`nav-item ${view === 'scope' ? 'active' : ''}`} type="button" onClick={() => setView('scope')}>
          <span className="nav-icon">▤</span> 考试范围
        </button>
        <button className={`nav-item ${view === 'plan' ? 'active' : ''}`} type="button" onClick={() => setView('plan')}>
          <span className="nav-icon">◷</span> 用户规划
        </button>

        <div className="sidebar-section-label courses-label">我的课程 <span>{courses.length}</span></div>
        <div className="course-list">
          {courses.map((entry) => (
            <button type="button" key={entry.id} className={`course-item ${entry.id === courseId ? 'selected' : ''}`}
              onClick={() => selectCourse(entry.id)}>
              <span className="course-dot" /><span>{entry.name}</span>
            </button>
          ))}
          {connection === 'connected' && courses.length === 0 && <p className="sidebar-empty">还没有课程，从上方开始创建。</p>}
        </div>
        <div className="sidebar-bottom">
          <span className={`connection-light ${connection}`} />
          <div><strong>{connection === 'connected' ? '学习记录已连接' : connection === 'checking' ? '正在连接' : '暂时无法连接'}</strong>
            <small>{connection === 'database-unavailable' ? '数据库需要检查' : connection === 'offline' ? '请启动本机服务' : '本机学习空间'}</small></div>
          {connection !== 'connected' && <button className="retry-button" type="button" onClick={refreshAll}>重试</button>}
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div><p className="eyebrow">你的学习工作台</p><h1>{course?.name ?? '从一门课程开始'}</h1>
            <p className="topbar-subtitle">{course ? (view === 'scope' ? '确认这次考什么，再安排复习。' : '把复习安排交还给你的真实时间。') : '创建课程后，再逐步补充资料和考试范围。'}</p></div>
          {course && <div className="topbar-actions">
            <button type="button" className="button secondary" onClick={() => setModal('source')}>＋ 添加资料</button>
            <button type="button" className="button primary" onClick={() => setModal('exam')}>＋ 创建考试</button>
          </div>}
        </header>

        {notice && <div className={`notice ${notice.kind}`} role="status"><span>{notice.text}</span>
          {notice.kind === 'error' && <button type="button" onClick={refreshAll}>刷新数据</button>}
          <button type="button" className="notice-close" onClick={() => setNotice(null)} aria-label="关闭提示">×</button></div>}

        {connection !== 'connected' ? (
          <section className="center-empty">
            <div className="empty-symbol">◌</div>
            <h2>{connection === 'checking' ? '正在连接学习空间' : connection === 'database-unavailable' ? '学习记录暂时无法读取' : '暂时无法连接本机服务'}</h2>
            <p>确认后端服务和数据库已启动，然后重试。</p>
            <button className="button primary" type="button" onClick={refreshAll}>重新连接</button>
          </section>
        ) : !course ? (
          <section className="center-empty">
            <div className="empty-symbol">＋</div>
            <h2>先创建第一门课程</h2>
            <p>只要填写课程名称，资料和考试可以之后再补充。</p>
            <button className="button primary" type="button" onClick={() => setModal('course')}>创建课程</button>
          </section>
        ) : (
          <div className="workspace">
            <div className="view-tabs" role="tablist" aria-label="课程视图">
              <button role="tab" aria-selected={view === 'scope'} className={view === 'scope' ? 'active' : ''} type="button" onClick={() => setView('scope')}>考试范围</button>
              <button role="tab" aria-selected={view === 'plan'} className={view === 'plan' ? 'active' : ''} type="button" onClick={() => setView('plan')}>用户规划</button>
            </div>
            {loadingCourse ? <p className="loading-line">正在读取课程数据…</p> : view === 'scope' ? (
              <>
                <section className="exam-hero">
                  <div className="hero-info"><span className="hero-kicker">本次目标</span>
                    <h2>{exam ? exam.name : '先确定一场考试'}</h2>
                    <p>{exam ? `${formatDate(exam.exam_date)} · 复习范围由你决定` : '课程已准备好，创建考试后就能选择考点。'}</p>
                  </div>
                  {exam && <div className="countdown" aria-label={days !== null && days >= 0 ? `距离考试还有 ${days} 天` : '考试日期已过'}>
                    {days !== null && days >= 0 ? <><strong>{days}</strong><span>天后考试</span></> : <span>考试日期已过</span>}
                  </div>}
                  <div className="hero-select">
                    {exams.length > 0 ? <label>切换考试<select value={examId} onChange={(event) => selectExam(event.target.value)}>
                      {exams.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                    </select></label> : <button className="button white" type="button" onClick={() => setModal('exam')}>创建考试</button>}
                  </div>
                </section>

                {!exam ? <><section className="setup-card card"><div className="empty-symbol small">日</div><h2>还没有设置考试</h2>
                  <p>先填考试名称和日期，再选择本次会考的知识点。</p>
                  <button className="button primary" type="button" onClick={() => setModal('exam')}>＋ 创建考试</button></section>
                  <section className="card knowledge-card pre-exam-knowledge">
                    <div className="card-heading"><div><p className="eyebrow">提前准备</p><h2>课程知识点</h2><p>也可以先整理知识目录和掌握状态，之后再创建考试。</p></div>
                      <button className="button secondary" type="button" onClick={() => { setPointType('point'); setModal('point') }}>＋ 添加知识点</button></div>
                    <div className="toolbar"><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索知识点" aria-label="搜索知识点" />
                      <button type="button" className="text-button" onClick={() => { setPointType('chapter'); setModal('point') }}>＋ 新建章节</button></div>
                    {points.length === 0 ? <div className="list-empty">还没有知识点，可以先添加一个。</div> : <div className="point-list">
                      {groups.grouped.map(({ chapter, children }) => <div className="chapter" key={chapter.id}><div className="chapter-head"><div><strong>{chapter.name}</strong><small>{children.length} 个知识点</small></div></div>
                        {children.length ? children.map(renderPoint) : <p className="chapter-empty">这一章还没有知识点。</p>}</div>)}
                      {groups.ungrouped.length > 0 && <div className="chapter"><div className="chapter-head"><div><strong>其他知识点</strong><small>{groups.ungrouped.length} 个知识点</small></div></div>{groups.ungrouped.map(renderPoint)}</div>}
                    </div>}
                  </section></> : (
                  <>
                    <div className="metrics">
                      <div className="metric"><span>课程知识点</span><strong>{leafPoints.length}</strong><small>属于这门课程</small></div>
                      <div className="metric"><span>本次已选考点</span><strong>{includedCount}</strong><small>{draftDirty ? '尚未保存的选择' : '当前草稿'}</small></div>
                      <div className="metric"><span>重点考点</span><strong>{importantCount}</strong><small>优先安排复习</small></div>
                      <div className="metric"><span>我已掌握</span><strong>{masteredCount}</strong><small>按用户自评统计</small></div>
                    </div>
                    <div className="work-grid">
                      <section className="card knowledge-card">
                        <div className="card-heading"><div><p className="eyebrow">01 · 选择考点</p><h2>知识点与考试范围</h2><p>勾选本次会考的内容，重点考点可单独标记。</p></div>
                          <button className="button secondary" type="button" onClick={() => { setPointType('point'); setModal('point') }}>＋ 添加知识点</button></div>
                        <div className="toolbar"><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索知识点" aria-label="搜索知识点" />
                          <button type="button" className="text-button" onClick={() => { setPointType('chapter'); setModal('point') }}>＋ 新建章节</button></div>
                        {leafPoints.length === 0 && chapters.length === 0 ? <div className="list-empty">还没有知识点。可以先新建章节，也可以直接添加知识点。</div> : (
                          <div className="point-list">
                            {groups.grouped.map(({ chapter, children }) => <div className="chapter" key={chapter.id}>
                              <div className="chapter-head"><div><strong>{chapter.name}</strong><small>{children.length} 个知识点</small></div>
                                {children.length > 0 && <div className="chapter-actions"><button type="button" onClick={() => setChapterIncluded(chapter.id, true)}>全选</button><button type="button" onClick={() => setChapterIncluded(chapter.id, false)}>清除</button></div>}</div>
                              {children.length ? children.map(renderPoint) : <p className="chapter-empty">这一章还没有知识点。</p>}
                            </div>)}
                            {groups.ungrouped.length > 0 && <div className="chapter"><div className="chapter-head"><div><strong>其他知识点</strong><small>{groups.ungrouped.length} 个知识点</small></div></div>
                              {groups.ungrouped.map(renderPoint)}</div>}
                            {search && groups.grouped.length === 0 && groups.ungrouped.length === 0 && <div className="list-empty">没有找到相关知识点。</div>}
                          </div>
                        )}
                      </section>
                      <aside className="summary-column">
                        <section className="card summary-card"><p className="eyebrow">02 · 保存与确认</p><h2>本次考试范围</h2>
                          {loadingExam ? <p>正在读取考试范围…</p> : <>
                            <div className="summary-stat"><strong>{includedCount}</strong><span>个考点纳入本次考试<br />其中 {importantCount} 个重点</span></div>
                            <p className="muted">{draftDirty ? '你有尚未保存的改动。' : draft?.draft_version ? `草稿第 ${draft.draft_version} 版已保存。` : '尚未保存范围草稿。'}</p>
                            <div className="stack-buttons"><button className="button primary" type="button" disabled={!!busy || !draft || !draftDirty} onClick={saveDraft}>保存草稿</button>
                              <button className="button secondary" type="button" disabled={!!busy || !draft || draftDirty || !includedCount || confirmedMatchesDraft} onClick={confirmScope}>{confirmedMatchesDraft ? '当前范围已确认' : '确认考试范围'}</button></div>
                            {confirmed && <div className="confirmed-chip">✓ 已确认第 {confirmed.scope_version} 版 · {confirmed.items.filter((item) => item.included).length} 个考点</div>}
                          </>}
                        </section>
                        <section className="card history-card"><p className="eyebrow">范围版本</p><h2>历史记录</h2>
                          {confirmed ? <><label className="history-select">查看已确认版本<select value={shownVersion?.scope_version ?? confirmed.scope_version} onChange={(event) => showVersion(Number(event.target.value))}>
                            {Array.from({ length: confirmed.scope_version }, (_, index) => confirmed.scope_version - index).map((version) => <option value={version} key={version}>第 {version} 版{version === confirmed.scope_version ? ' · 最新' : ''}</option>)}
                          </select></label><p className="muted">{shownVersion?.items.filter((item) => item.included).length ?? 0} 个考点；历史版本只读，不会改变当前草稿。</p>
                          <div className="history-items">{shownVersion?.items.map((item) => <div className="history-item" key={item.point_id}>
                            <span>{points.find((point) => point.id === item.point_id)?.name ?? `历史知识点（${item.point_id.slice(0, 12)}…）`}</span>
                            <small>{item.included ? (item.priority === 'important' ? '重点' : '普通') : '不考'}</small>
                          </div>)}</div></>
                            : <p className="muted">确认考试范围后，旧版本会在这里保留。</p>}
                        </section>
                      </aside>
                    </div>
                  </>
                )}
                <section className="card sources-card"><div className="card-heading"><div><p className="eyebrow">课程资料</p><h2>已添加的资料</h2><p>资料按课程保存，考试范围可独立调整。</p></div>
                  <button type="button" className="button secondary" onClick={() => setModal('source')}>＋ 添加资料</button></div>
                  {sources.length ? <div className="source-list">{sources.map((source) => <div className="source-row" key={source.id}>
                    <span className="source-icon">{source.kind === 'link' ? '↗' : '≡'}</span><div><strong>{source.title}</strong>
                      <small>{source.kind === 'link' ? source.uri : `笔记 · ${source.note_text?.slice(0, 64) ?? ''}`}</small></div><span className="source-state">已登记</span></div>)}</div>
                    : <div className="list-empty">还没有资料。你也可以先确定考试范围，之后再添加。</div>}
                </section>
              </>
            ) : (
              <div className="plan-view"><section className="exam-hero compact"><div className="hero-info"><span className="hero-kicker">我的复习节奏</span><h2>用户规划</h2>
                <p>{exam ? `${exam.name} · ${formatDate(exam.exam_date)}` : '先创建一场考试，再确定本次复习目标。'}</p></div>
                {exam && days !== null && days >= 0 && <div className="countdown"><strong>{days}</strong><span>天后考试</span></div>}</section>
                <div className="plan-grid"><section className="card plan-main"><div className="plan-illustration">◷</div><p className="eyebrow">下一步</p>
                  <h2>先把这次要复习的内容定下来</h2><p>考试范围确认后，才能按你的可用时间安排复习。每日任务和调整预览正在准备中；你现在可以先保存考试目标。</p>
                  <button className="button primary" type="button" onClick={() => setView('scope')}>前往考试范围</button></section>
                  <section className="card plan-side"><p className="eyebrow">已确认的目标</p><h2>{exam?.name ?? '尚未创建考试'}</h2>
                    {confirmed ? <><div className="summary-stat"><strong>{confirmed.items.filter((item) => item.included).length}</strong><span>个已确认考点<br />{confirmed.items.filter((item) => item.included && item.priority === 'important').length} 个重点</span></div>
                      <p className="muted">范围第 {confirmed.scope_version} 版，后续安排会以此为依据。</p></>
                      : <p className="muted">完成考试范围确认后，这里会显示真实的目标信息。</p>}</section></div>
              </div>
            )}
          </div>
        )}
      </main>

      {modal === 'course' && <Dialog title="创建课程" notice={notice} onClose={() => setModal(null)}><p className="dialog-intro">先给课程起个名字，教材和资料之后再添加。</p>
        <form onSubmit={submitCourse}><label className="form-field">课程名称<input required maxLength={100} autoFocus value={courseName} onChange={(event) => setCourseName(event.target.value)} placeholder="例如：高等数学" /></label>
          <label className="form-field">课程说明 <span>选填</span><textarea maxLength={500} value={courseDescription} onChange={(event) => setCourseDescription(event.target.value)} placeholder="例如：本学期的高数课程" /></label>
          <div className="dialog-actions"><button className="button secondary" type="button" onClick={() => setModal(null)}>取消</button><button className="button primary" disabled={!!busy} type="submit">创建课程</button></div></form></Dialog>}

      {modal === 'source' && <Dialog title="添加课程资料" notice={notice} onClose={() => setModal(null)}><p className="dialog-intro">可以添加多份链接或笔记。目前会保存链接和笔记，暂不会自动读取网页正文。</p>
        <form onSubmit={submitSource}><div className="segmented"><button type="button" className={sourceKind === 'link' ? 'active' : ''} onClick={() => { setSourceKind('link'); setSourceValue('') }}>网页链接</button>
          <button type="button" className={sourceKind === 'note' ? 'active' : ''} onClick={() => { setSourceKind('note'); setSourceValue('') }}>文字笔记</button></div>
          <label className="form-field">资料标题<input required maxLength={200} autoFocus value={sourceTitle} onChange={(event) => setSourceTitle(event.target.value)} placeholder="例如：第一章课件" /></label>
          <label className="form-field">{sourceKind === 'link' ? '链接地址' : '笔记内容'}{sourceKind === 'link'
            ? <input required type="url" value={sourceValue} onChange={(event) => setSourceValue(event.target.value)} placeholder="https://…" />
            : <textarea required rows={6} value={sourceValue} onChange={(event) => setSourceValue(event.target.value)} placeholder="粘贴或输入你的课堂笔记" />}</label>
          <div className="dialog-actions"><button className="button secondary" type="button" onClick={() => setModal(null)}>取消</button><button className="button primary" disabled={!!busy} type="submit">保存资料</button></div></form></Dialog>}

      {modal === 'point' && <Dialog title={pointType === 'chapter' ? '新建章节' : '添加知识点'} notice={notice} onClose={() => setModal(null)}><p className="dialog-intro">知识目录属于课程，可以用于不同考试。</p>
        <form onSubmit={submitPoint}><div className="segmented"><button type="button" className={pointType === 'point' ? 'active' : ''} onClick={() => setPointType('point')}>知识点</button>
          <button type="button" className={pointType === 'chapter' ? 'active' : ''} onClick={() => setPointType('chapter')}>章节</button></div>
          <label className="form-field">{pointType === 'chapter' ? '章节名称' : '知识点名称'}<input required maxLength={160} autoFocus value={pointName} onChange={(event) => setPointName(event.target.value)} placeholder={pointType === 'chapter' ? '例如：第一章 函数与极限' : '例如：函数的极限'} /></label>
          {pointType === 'point' && <label className="form-field">所属章节 <span>选填</span><select value={pointParent} onChange={(event) => setPointParent(event.target.value)}><option value="">其他知识点</option>
            {chapters.map((chapter) => <option key={chapter.id} value={chapter.id}>{chapter.name}</option>)}</select></label>}
          <div className="dialog-actions"><button className="button secondary" type="button" onClick={() => setModal(null)}>取消</button><button className="button primary" disabled={!!busy} type="submit">保存</button></div></form></Dialog>}

      {modal === 'exam' && <Dialog title="创建考试" notice={notice} onClose={() => setModal(null)}><p className="dialog-intro">同一门课可以有多场考试，每场考试单独保存复习范围。</p>
        <form onSubmit={submitExam}><label className="form-field">考试名称<input required maxLength={100} autoFocus value={examName} onChange={(event) => setExamName(event.target.value)} placeholder="例如：高等数学期末考试" /></label>
          <label className="form-field">考试日期<input required type="date" value={examDate} onChange={(event) => setExamDate(event.target.value)} /></label>
          <div className="dialog-actions"><button className="button secondary" type="button" onClick={() => setModal(null)}>取消</button><button className="button primary" disabled={!!busy} type="submit">创建考试</button></div></form></Dialog>}
    </div>
  )
}

export default App
