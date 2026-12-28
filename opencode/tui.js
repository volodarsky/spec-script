// Часть плагина для экрана OpenCode: команда /specscript-version (установленная версия, последняя, обновление)
// и сообщение при запуске, когда вышла новая. Отключить проверку при запуске — настройка плагина { "updates": false }.

                                                   
import { DAY, LATEST, installed, latest, manual, newer } from './update.js';

                                                         

const plugin                    = {
  id: 'specscript',
  setup(ctx) {
    const current = installed();

    ctx.keymap.layer(() => ({
      mode: 'global',
      commands: [{
        id: 'specscript.version',
        title: 'SpecScript: версия и обновление',
        description: `Установлена ${current}; проверить, есть ли новее`,
        group: 'SpecScript',
        palette: true,
        slash: { name: 'specscript-version' },
        run: () => show(ctx, current),
      }],
    }));

    if (ctx.options.updates !== false) void onStart(ctx, current);
  },
};

/** При запуске: не чаще раза в сутки; без сети — молча, спросить можно командой. */
async function onStart(ctx         , current        ) {
  const [seen, save] = ctx.storage.store('update', { initial: { checkedAt: 0, latest: '' } });
  try {
    if (Date.now() - seen.checkedAt >= DAY) {
      const found = await latest();
      await save(s => { s.checkedAt = Date.now(); s.latest = found; });
    }
  } catch { return; }
  if (newer(seen.latest, current))
    ctx.ui.toast.show({ title: 'SpecScript', message: `Установлена ${current}, вышла ${seen.latest}. Обновить: /specscript-version`, variant: 'info', duration: 10_000 });
}

async function show(ctx         , current        ) {
  const title = `SpecScript ${current}`;
  let last        ;
  try { last = await latest(); }
  catch (e) { return ctx.ui.dialog.alert({ title, message: `Не удалось узнать последнюю версию: ${(e         ).message}` }); }
  if (!newer(last, current)) return ctx.ui.dialog.alert({ title, message: 'Установлена последняя версия.' });

  const location = ctx.location ?? ctx.data.location.default();
  const project = 'Версия инструментов в проекте меняется отдельно — тегом в package.json.';
  try {
    const { data } = await ctx.client.plugin.list({ location });
    const source = data.find(p => p.id === 'specscript')?.source;
    const target = source?.type === 'package' ? source.target : undefined;
    if (target !== LATEST) return ctx.ui.dialog.alert({ title, message: `Вышла ${last}. Обновить — в терминале:\n\n${manual(target)}\n\n${project}` });
    if (!await ctx.ui.dialog.confirm({ title, message: `Вышла ${last}. Обновить плагин?\n\n${project}`, label: { confirm: 'Обновить', cancel: 'Не сейчас' } })) return;
    await ctx.client.plugin.update({ location, targets: [target] });
    ctx.ui.toast.show({ title: 'SpecScript', message: `Плагин обновлён до ${last}`, variant: 'success' });
  } catch (e) {
    ctx.ui.toast.show({ title: 'SpecScript', message: `Не обновлён: ${(e         ).message}`, variant: 'error' });
  }
}

export default plugin;
