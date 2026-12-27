// Плагин OpenCode «specscript»: скиллы specscript-new и specscript-change и одноимённые команды.
// Скиллы — те же, что у плагина Claude Code (skills/), поправки для OpenCode — opencode/skills.ts.

                                               
import { loadSkills } from './skills.js';

const plugin                = {
  id: 'specscript',
  setup(ctx) {
    const skills = loadSkills();

    ctx.skill.transform(editor => {
      for (const s of skills) {
        if (editor.get(s.id)) editor.remove(s.id);
        // Skill.Info — брендированные строки схемы; значения те же, что у найденного в файлах скилла
        editor.add({ id: s.id, name: s.id, description: s.description, path: s.path, content: s.content }                                    );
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
