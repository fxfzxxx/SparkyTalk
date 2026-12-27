import {
  COMMAND_STEPS,
  EMPTY_LIVE,
  TRACE_LABEL,
  describeAction,
  describeProgress,
  describeStats,
  errorText,
  progressStep,
  reduceLive,
  type CommandLive,
  type CommandProposal,
} from '@sparkytalk/shared';
import { Check, Send } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Screen } from '@/components/screen';
import { Button, Card, T } from '@/components/ui';
import { api } from '@/lib/api';
import { C as Colors, MAX_WIDTH, MONO } from '@/lib/theme';

const EXAMPLES = ['一楼拉线完成了，二楼还要半天', '老板让我先去 22 Smith St', '客户想在厨房多加两个插座'];

type Status = 'pending' | 'superseded' | 'confirmed' | 'rejected';

interface Turn {
  transcript: string;
  proposal?: CommandProposal;
  status?: Status;
  error?: string;
}

// The console is dark, like a terminal.
const C = {
  bg: '#0B0F17',
  line: '#1E2A3D',
  text: '#C9D4E5',
  dim: '#6B7A92',
  cyan: '#4FD1FF',
  green: '#4ADE80',
  amber: '#FBBF24',
  code: '#7DD3FC',
};

/** Live view of the model at work: steps, context, reasoning, references and raw output. */
function AiConsole({ live }: { live: CommandLive }) {
  const [started] = useState(() => Date.now());
  const [now, setNow] = useState(started);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, []);
  const elapsed = (now - started) / 1000;
  const blink = Math.floor(elapsed * 2) % 2 === 0; // caret and status dot
  const step = progressStep(live.progress);
  const chars = live.thinking.length + live.output.length;
  const caret = blink ? '▍' : ' ';

  return (
    <View style={styles.console} accessibilityLiveRegion="polite" accessibilityLabel="AI 正在处理">
      <View style={styles.head}>
        <View style={[styles.dot, { opacity: blink ? 1 : 0.35 }]} />
        <Text style={[styles.mono, styles.brand]}>SPARKY·AI</Text>
        <Text style={[styles.mono, styles.dim, styles.flex]} numberOfLines={1}>
          {live.meta ? `${live.meta.model} · ${live.meta.effort}` : '连接中'}
          {live.meta && live.meta.turns > 1 ? ` · 第 ${live.meta.turns} 轮` : ''}
        </Text>
        <Text style={[styles.mono, styles.cyan]}>{elapsed.toFixed(1)}s</Text>
      </View>

      <View style={styles.steps}>
        {COMMAND_STEPS.map((s, i) => (
          <Text
            key={s.stage}
            style={[styles.mono, i < step ? styles.green : i === step ? styles.cyan : styles.dim]}>
            {i < step ? '✓' : i === step ? (blink ? '◉' : '○') : '○'} {s.label}
          </Text>
        ))}
      </View>

      {live.meta && (
        <Text style={styles.mono}>
          <Text style={styles.amber}>上下文 </Text>
          {live.meta.employees} 名员工 · {live.meta.sites} 个工地 · {live.meta.rooms} 个房间
        </Text>
      )}

      <Text style={[styles.mono, styles.amber, styles.gap]}>推理过程</Text>
      <Text style={[styles.mono, styles.block]} numberOfLines={6}>
        {live.thinking ? live.thinking.slice(-400) : step >= 1 ? '等待模型的推理摘要…' : ''}
        {live.progress?.stage !== 'writing' && step >= 1 ? caret : ''}
      </Text>

      {live.traces.length > 0 && (
        <>
          <Text style={[styles.mono, styles.amber, styles.gap]}>实体匹配</Text>
          <View style={styles.blockView}>
            {live.traces.map((t, i) => (
              <Text key={i} style={styles.mono}>
                <Text style={styles.cyan}>{TRACE_LABEL[t.kind]}</Text> “{t.spoken}” →{' '}
                {t.matched ? (
                  <Text style={styles.green}>{t.matched}</Text>
                ) : (
                  <Text style={styles.amber}>未匹配，待确认</Text>
                )}
              </Text>
            ))}
          </View>
        </>
      )}

      {live.output !== '' && (
        <>
          <Text style={[styles.mono, styles.amber, styles.gap]}>输出流</Text>
          <Text style={[styles.mono, styles.code]} numberOfLines={4}>
            {live.output.slice(-200)}
            {caret}
          </Text>
        </>
      )}

      <View style={styles.foot}>
        <Text style={[styles.mono, styles.cyan, styles.flex]}>
          {live.progress ? describeProgress(live.progress) : '正在发送…'}
        </Text>
        <Text style={[styles.mono, styles.dim]}>{chars.toLocaleString('en-NZ')} 字符</Text>
      </View>
    </View>
  );
}

/**
 * Say or type what happened ("老板让我先去 Lot 23", "一楼拉线完成了") → AI proposal → confirm.
 * Replies continue the conversation: a correction, an answer, or a tap on one of the AI's options.
 * TODO: voice recording + speech-to-text (provider to be chosen, see CLAUDE.md 语音控制).
 */
export default function TalkScreen() {
  const scroll = useRef<ScrollView>(null);
  const [text, setText] = useState('');
  const [thread, setThread] = useState<Turn[]>([]);
  const [live, setLive] = useState<CommandLive | null>(null);
  const [busy, setBusy] = useState(false);

  const last = thread[thread.length - 1];
  const open = last?.proposal && last.status === 'pending' ? last.proposal : null;

  async function send(message: string) {
    const transcript = message.trim();
    if (!transcript || busy) return;
    // A reply continues the open proposal; otherwise this starts a new conversation.
    const parentId = open?.proposalId;
    setThread((t) => [
      ...(parentId
        ? t.map((turn) => (turn.status === 'pending' ? { ...turn, status: 'superseded' as const } : turn))
        : []),
      { transcript },
    ]);
    setText('');
    setBusy(true);
    setLive(EMPTY_LIVE);
    try {
      const proposal = await api.commandStream(
        transcript,
        (e) => setLive((s) => reduceLive(s ?? EMPTY_LIVE, e)),
        parentId,
      );
      setThread((t) =>
        t.map((turn, i) => (i === t.length - 1 ? { ...turn, proposal, status: 'pending' } : turn)),
      );
    } catch (err) {
      const error = errorText(err);
      setThread((t) =>
        t.map((turn, i) =>
          i === t.length - 1
            ? { ...turn, error }
            : turn.proposal?.proposalId === parentId
              ? { ...turn, status: 'pending' }
              : turn,
        ),
      );
    } finally {
      setBusy(false);
      setLive(null);
    }
  }

  async function resolve(kind: 'confirm' | 'reject') {
    if (!open) return;
    setBusy(true);
    try {
      if (kind === 'confirm') await api.confirmCommand(open.proposalId);
      else await api.reject(open.proposalId);
      setThread((t) =>
        t.map((turn) =>
          turn.proposal === open
            ? { ...turn, status: kind === 'confirm' ? 'confirmed' : 'rejected' }
            : turn,
        ),
      );
    } catch (err) {
      const error = errorText(err);
      setThread((t) => t.map((turn) => (turn.proposal === open ? { ...turn, error } : turn)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen
      ref={scroll}
      title="AI 助手"
      subtitle="说一句话改安排、报进度，确认后才保存"
      onContentSizeChange={() => thread.length > 0 && scroll.current?.scrollToEnd({ animated: true })}
      footer={
        <View style={styles.composer}>
          <TextInput
            accessibilityLabel="对 AI 说"
            multiline
            value={text}
            onChangeText={setText}
            placeholder={open ? '不对的话直接说，例如「是二楼」' : '例如：一楼拉线完成了，二楼还要半天'}
            placeholderTextColor={Colors.muted}
            style={styles.input}
          />
          <Button
            title={busy ? '处理中' : open ? '回复' : '发送'}
            icon={Send}
            disabled={busy || !text.trim()}
            onPress={() => void send(text)}
          />
        </View>
      }>
      {thread.length === 0 &&
        !live &&
        EXAMPLES.map((example) => (
          <Pressable
            key={example}
            accessibilityRole="button"
            onPress={() => setText(example)}
            style={({ pressed }) => [styles.example, pressed && styles.faded]}>
            <T>{example}</T>
          </Pressable>
        ))}

      {thread.map((turn, i) => {
        const p = turn.proposal;
        const isOpen = p && turn.status === 'pending';
        const applicable = p?.actions.some((a) => a.type !== 'clarify');
        return (
          <View key={i} style={styles.turn}>
            <View style={styles.bubble}>
              <T style={{ color: '#ffffff' }}>{turn.transcript}</T>
            </View>
            {p && (
              <Card style={!isOpen && styles.faded}>
                <T kind="strong">{p.summary}</T>
                {p.actions.map((a, j) => (
                  <View key={j} style={styles.action}>
                    <T kind={a.type === 'clarify' ? 'strong' : 'body'}>
                      {a.type === 'clarify' ? a.question : describeAction(a)}
                    </T>
                    {p.issues
                      .filter((issue) => issue.index === j)
                      .map((issue) => (
                        <T key={issue.problem} kind="small" color="red">
                          {issue.problem}
                        </T>
                      ))}
                    {isOpen && a.type === 'clarify' && a.options.length > 0 && (
                      <View style={styles.options}>
                        {a.options.map((o) => (
                          <Button key={o} title={o} variant="lime" disabled={busy} onPress={() => void send(o)} />
                        ))}
                      </View>
                    )}
                  </View>
                ))}
                {p.stats && (
                  <T kind="mono" color="muted" style={styles.stats}>
                    {describeStats(p.stats)}
                  </T>
                )}
                {isOpen ? (
                  <View style={styles.row}>
                    {applicable && (
                      <Button
                        title="确认"
                        icon={Check}
                        style={styles.flex}
                        disabled={busy || p.issues.length > 0}
                        onPress={() => void resolve('confirm')}
                      />
                    )}
                    <Button
                      title="取消"
                      variant="secondary"
                      style={styles.flex}
                      disabled={busy}
                      onPress={() => void resolve('reject')}
                    />
                  </View>
                ) : (
                  <T kind="small" color="muted">
                    {turn.status === 'superseded' && '已被下一轮回答替代'}
                    {turn.status === 'confirmed' && '已保存'}
                    {turn.status === 'rejected' && '已取消'}
                  </T>
                )}
              </Card>
            )}
            {turn.error && (
              <T kind="small" color="red">
                {turn.error}
              </T>
            )}
          </View>
        );
      })}

      {live && <AiConsole live={live} />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, padding: 10, width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center' },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    maxHeight: 140,
    paddingHorizontal: 18,
    paddingVertical: 13,
    fontSize: 16,
    lineHeight: 22,
    color: Colors.ink,
    backgroundColor: Colors.surface,
    borderRadius: 24,
  },
  example: { padding: 18, backgroundColor: Colors.surface, borderRadius: 24 },
  turn: { gap: 8 },
  bubble: {
    alignSelf: 'flex-end',
    maxWidth: '85%',
    paddingVertical: 10,
    paddingHorizontal: 16,
    backgroundColor: Colors.ink,
    borderRadius: 22,
    borderBottomRightRadius: 6,
  },
  faded: { opacity: 0.55 },
  action: { gap: 4 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  stats: { fontSize: 11 },
  row: { flexDirection: 'row', gap: 8 },

  console: {
    backgroundColor: C.bg,
    borderColor: C.line,
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    gap: 2,
  },
  mono: { fontFamily: MONO, fontSize: 12, lineHeight: 18, color: C.text },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingBottom: 8,
    marginBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
  },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.green },
  brand: { color: C.cyan, fontWeight: '700', letterSpacing: 1.5 },
  steps: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, marginBottom: 4 },
  gap: { marginTop: 8 },
  block: { borderLeftWidth: 2, borderLeftColor: C.line, paddingLeft: 8 },
  blockView: { borderLeftWidth: 2, borderLeftColor: C.line, paddingLeft: 8 },
  code: { color: C.code, backgroundColor: '#060912', padding: 8, borderRadius: 6 },
  foot: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  flex: { flex: 1 },
  dim: { color: C.dim },
  cyan: { color: C.cyan },
  green: { color: C.green },
  amber: { color: C.amber },
});
