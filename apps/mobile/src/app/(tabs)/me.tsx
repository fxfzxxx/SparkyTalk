import { ROLE_LABELS, clock, nzMinutes, type OutboxEntry } from '@sparkytalk/shared';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Screen } from '@/components/screen';
import { Avatar, Button, Card, T } from '@/components/ui';
import { api } from '@/lib/api';
import { clearCache, outbox, siteNameOf, useOutbox } from '@/lib/data';
import { setSession, useSession } from '@/lib/session';

const KIND: Record<OutboxEntry['record']['kind'], string> = {
  visit: '打卡',
  progress: '房间进度',
  item: '工作项',
  note: '备注',
  materials: '材料',
  count: '盘点',
  'materials-delete': '删除材料记录',
  location: '工地位置',
};

function describe({ record, at }: OutboxEntry) {
  const what =
    record.kind === 'visit'
      ? record.type === 'enter' || record.type === 'manual_checkin'
        ? '到场'
        : '离场'
      : KIND[record.kind];
  return `${clock(nzMinutes(new Date(at)))} ${record.siteId ? siteNameOf(record.siteId) : '库存'} ${what}`;
}

export default function MeScreen() {
  const user = useSession()?.user;
  const { waiting, refused } = useOutbox();
  const [busy, setBusy] = useState(false);
  if (!user) return null;

  async function logout() {
    setBusy(true);
    await outbox.flush();
    await api.logout().catch(() => undefined);
    clearCache();
    await setSession(null);
  }

  return (
    <Screen title="我">
      <Card>
        <View style={s.row}>
          <Avatar name={user.name} />
          <View style={s.flex}>
            <T kind="heading">{user.name}</T>
            <T kind="small" color="muted">
              {[ROLE_LABELS[user.role].zh, user.companyName].filter(Boolean).join('，')}
            </T>
          </View>
        </View>
      </Card>

      {refused.length > 0 && (
        <Card>
          <T kind="heading">没有保存成功</T>
          {refused.map((e) => (
            <View key={e.id} style={s.row}>
              <View style={s.flex}>
                <T kind="small">{describe(e)}</T>
                <T kind="small" color="red">
                  {e.problem}
                </T>
              </View>
              <Button title="知道了" variant="secondary" onPress={() => outbox.dismiss(e.id)} />
            </View>
          ))}
        </Card>
      )}

      <Card>
        <T kind="heading">{waiting.length ? `${waiting.length} 条等待上传` : '记录都已上传'}</T>
        {waiting.map((e) => (
          <T key={e.id} kind="small" color="soft">
            {describe(e)}
          </T>
        ))}
        {waiting.length > 0 && (
          <Button title="现在上传" variant="secondary" onPress={() => void outbox.flush()} />
        )}
        <T kind="small" color="muted">
          工地没信号也可以照常打卡和改进度，先存在手机里，有信号就自动上传。
        </T>
      </Card>

      <Card>
        <T kind="heading">位置怎么用</T>
        <T kind="small" color="soft">
          只在你进出当天安排的工地时记录到场和离场时间，不做全天定位。不允许后台定位也能用，点「我到了」手动打卡就行。
        </T>
      </Card>

      <Button title={busy ? '正在退出…' : '退出登录'} variant="white" disabled={busy} onPress={() => void logout()} />
      {waiting.length > 0 && (
        <T kind="small" color="muted">
          现在退出不会丢：没上传的记录留在这台手机里，你下次登录后再上传。
        </T>
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1 },
});
