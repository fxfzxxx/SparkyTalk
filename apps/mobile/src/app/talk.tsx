import {
  COMMAND_STEPS,
  EMPTY_LIVE,
  TRACE_LABEL,
  describeAction,
  describeProgress,
  describeStats,
  progressStep,
  reduceLive,
  type CommandLive,
  type CommandProposal,
} from '@sparkytalk/shared';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, Fonts, MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/lib/api';

type Status = 'pending' | 'superseded' | 'confirmed' | 'rejected';

interface Turn {
  transcript: string;
  proposal?: CommandProposal;
  status?: Status;
  error?: string;
}

// The console is always dark, like a terminal, in light and dark mode.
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
  const theme = useTheme();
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
      const error = err instanceof Error ? err.message : String(err);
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
      const error = err instanceof Error ? err.message : String(err);
      setThread((t) => t.map((turn) => (turn.proposal === open ? { ...turn, error } : turn)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <ScrollView
          ref={scroll}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}>
          <ThemedText type="subtitle">说一句</ThemedText>

          {thread.map((turn, i) => {
            const p = turn.proposal;
            const isOpen = p && turn.status === 'pending';
            const applicable = p?.actions.some((a) => a.type !== 'clarify');
            return (
              <View key={i} style={styles.turn}>
                <View style={[styles.bubble, { backgroundColor: theme.accent }]}>
                  <ThemedText style={{ color: theme.onAccent }}>{turn.transcript}</ThemedText>
                </View>
                {p && (
                  <ThemedView
                    type="backgroundElement"
                    style={[styles.card, !isOpen && styles.faded]}>
                    <ThemedText type="smallBold">{p.summary}</ThemedText>
                    {p.actions.map((a, j) => (
                      <View key={j} style={styles.action}>
                        <ThemedText type={a.type === 'clarify' ? 'smallBold' : 'default'}>
                          {a.type === 'clarify' ? `❓ ${a.question}` : `• ${describeAction(a)}`}
                        </ThemedText>
                        {p.issues
                          .filter((issue) => issue.index === j)
                          .map((issue) => (
                            <ThemedText key={issue.problem} type="small" themeColor="danger">
                              {issue.problem}
                            </ThemedText>
                          ))}
                        {isOpen && a.type === 'clarify' && a.options.length > 0 && (
                          <View style={styles.options}>
                            {a.options.map((o) => (
                              <Pressable
                                key={o}
                                accessibilityRole="button"
                                disabled={busy}
                                onPress={() => void send(o)}
                                style={({ pressed }) => [
                                  styles.option,
                                  { borderColor: theme.accent },
                                  pressed && { backgroundColor: theme.accent },
                                ]}>
                                {({ pressed }) => (
                                  <ThemedText
                                    type="smallBold"
                                    style={{ color: pressed ? theme.onAccent : theme.accent }}>
                                    {o}
                                  </ThemedText>
                                )}
                              </Pressable>
                            ))}
                          </View>
                        )}
                      </View>
                    ))}
                    {p.stats && (
                      <ThemedText type="small" themeColor="textSecondary" style={styles.stats}>
                        {describeStats(p.stats)}
                      </ThemedText>
                    )}
                    {isOpen ? (
                      <>
                        <View style={styles.row}>
                          {applicable && (
                            <Button
                              title="确认"
                              disabled={busy || p.issues.length > 0}
                              onPress={() => void resolve('confirm')}
                            />
                          )}
                          <Button
                            title="取消"
                            variant="secondary"
                            disabled={busy}
                            onPress={() => void resolve('reject')}
                          />
                        </View>
                        <ThemedText type="small" themeColor="textSecondary">
                          不对？直接在下面告诉 AI 怎么改
                        </ThemedText>
                      </>
                    ) : (
                      <ThemedText type="small" themeColor="textSecondary">
                        {turn.status === 'superseded' && '已被下一轮回答替代'}
                        {turn.status === 'confirmed' && '✓ 已保存'}
                        {turn.status === 'rejected' && '已取消'}
                      </ThemedText>
                    )}
                  </ThemedView>
                )}
                {turn.error && (
                  <ThemedText type="small" themeColor="danger">
                    {turn.error}
                  </ThemedText>
                )}
              </View>
            );
          })}

          {live && <AiConsole live={live} />}

          <TextInput
            multiline
            value={text}
            onChangeText={setText}
            placeholder={
              open
                ? '回复 AI：例如「不对，是二楼」或回答它的问题'
                : '例如：拉线完成了一楼加二楼主人套房，二楼其他打好洞了，还要半天'
            }
            placeholderTextColor={theme.textSecondary}
            style={[styles.input, { color: theme.text, backgroundColor: theme.backgroundElement }]}
          />
          <Button
            title={busy ? 'AI 处理中…' : open ? '回复' : '发送'}
            disabled={busy || !text.trim()}
            onPress={() => void send(text)}
          />
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, flexDirection: 'row', justifyContent: 'center' },
  safeArea: { flex: 1, maxWidth: MaxContentWidth },
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.three,
  },
  input: { minHeight: 80, borderRadius: Spacing.two, padding: Spacing.three, fontSize: 16 },
  turn: { gap: Spacing.two },
  bubble: {
    alignSelf: 'flex-end',
    maxWidth: '85%',
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.three,
    borderBottomRightRadius: 2,
  },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.two },
  faded: { opacity: 0.55 },
  action: { gap: Spacing.one },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, marginTop: Spacing.one },
  option: {
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: Spacing.one + 2,
    paddingHorizontal: Spacing.three,
    minHeight: 36,
    justifyContent: 'center',
  },
  stats: { fontFamily: Fonts?.mono, fontSize: 11 },
  row: { flexDirection: 'row', gap: Spacing.two },

  console: {
    backgroundColor: C.bg,
    borderColor: C.line,
    borderWidth: 1,
    borderRadius: Spacing.two + 2,
    padding: Spacing.three,
    gap: 2,
  },
  mono: { fontFamily: Fonts?.mono, fontSize: 12, lineHeight: 18, color: C.text },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingBottom: Spacing.two,
    marginBottom: Spacing.one,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
  },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.green },
  brand: { color: C.cyan, fontWeight: '700', letterSpacing: 1.5 },
  steps: { flexDirection: 'row', flexWrap: 'wrap', columnGap: Spacing.three, marginBottom: Spacing.one },
  gap: { marginTop: Spacing.two },
  block: { borderLeftWidth: 2, borderLeftColor: C.line, paddingLeft: Spacing.two },
  blockView: { borderLeftWidth: 2, borderLeftColor: C.line, paddingLeft: Spacing.two },
  code: { color: C.code, backgroundColor: '#060912', padding: Spacing.two, borderRadius: 6 },
  foot: {
    flexDirection: 'row',
    gap: Spacing.two,
    marginTop: Spacing.two,
    paddingTop: Spacing.two,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  flex: { flex: 1 },
  dim: { color: C.dim },
  cyan: { color: C.cyan },
  green: { color: C.green },
  amber: { color: C.amber },
});
