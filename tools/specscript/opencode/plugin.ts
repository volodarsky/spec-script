// Плагин OpenCode «specscript»: скиллы specscript-new и specscript-change и одноимённые команды.
// Скиллы — те же, что у плагина Claude Code (skills/), поправки для OpenCode — opencode/skills.ts.

import type { Plugin } from '@opencode/plugin';
import { LOADED } from '../src/doctor-opencode.ts';
import { loadSkills } from './skills.ts';
import { installed } from './update.ts';

// Читаются вместе с кодом, а не в setup: когда в локальной папке сменился только package.json, OpenCode (2.7.0) вызывает setup
// прежнего кода ещё раз — и тот назвал бы себя новой версией.
const skills = loadSkills(), version = installed();

const plugin: Plugin.Plugin = {
  id: 'specscript',
  setup(ctx) {
    // Версия именно загруженного плагина: на диске к моменту вопроса может лежать уже другая. Её читает specscript doctor.
    // У OpenCode прежних версий такого места нет — тогда doctor ответит «неизвестно».
    void ctx.shell?.hook('create.before', input => { input.env[LOADED] = version; });

    ctx.skill.transform(editor => {
      for (const s of skills) {
        if (editor.get(s.id)) editor.remove(s.id);
        // Skill.Info — брендированные строки схемы; значения те же, что у найденного в файлах скилла
        editor.add({ id: s.id, name: s.id, description: s.description, path: s.path, content: s.content } as Parameters<typeof editor.add>[0]);
      }
    });

    // Команда — короткий путь для человека: «/specscript-new <материалы>» = загрузить скилл и работать по нему.
    ctx.command.transform(editor => {
      for (const s of skills) {
        editor.add({
          name: s.id,
          description: s.description.split(/(?<=[.!?])\s/)[0],
          async execute({ sessionID, prompt, delivery }) {
            const text = `Загрузи скилл \`${s.id}\` и работай по нему.${prompt.text.trim() ? `\n\n${prompt.text}` : ''}`;
            await ctx.session.prompt({ ...prompt, sessionID, text, delivery });
          },
        });
      }
    });
  },
};

export default plugin;
