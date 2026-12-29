import { nzDate, shortDate } from '@sparkytalk/shared';
import { useRouter } from 'expo-router';
import { ClipboardList } from 'lucide-react-native';
import { View } from 'react-native';

import { Button, Card, T } from '@/components/ui';
import { useCatalogue, useCountTasks } from '@/lib/data';
import { useSession } from '@/lib/session';
import { C } from '@/lib/theme';

/** On the home screen: what the owner asked me to count. */
export function CountTasks() {
  const router = useRouter();
  const me = useSession()?.user.id;
  const { tasks } = useCountTasks();
  useCatalogue(); // to have it when there is no signal at the van
  const today = nzDate();
  return tasks
    ?.filter((t) => t.assigneeId === me)
    .map((t) => (
      <Card key={t.id} style={{ backgroundColor: C.cream }}>
        <View>
          <T kind="heading">请点一下{t.where}的材料</T>
          <T kind="small" color="creamText">
            {t.due < today ? `${shortDate(t.due)}就该点完了` : t.due === today ? '今天点完' : `${shortDate(t.due)}前点完`}
            {t.note ? `。${t.note}` : ''}
          </T>
        </View>
        <Button title="开始点" icon={ClipboardList} onPress={() => router.push(`/count/${t.id}`)} />
      </Card>
    ));
}
