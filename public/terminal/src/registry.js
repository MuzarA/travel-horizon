// Все команды в одной таблице. help строится из неё же, поэтому список всегда честный.
// Object.create(null): у таблицы нет прототипа, ввод "constructor" не найдёт встроенную функцию.
import { baseCommands } from './commands.js';
import { funCommands, wrapRm } from './fun.js';
import { questCommands, questOnCat } from './quest.js';

const cat = baseCommands.cat;

export const allCommands = Object.assign(Object.create(null), baseCommands, {
  rm: wrapRm(baseCommands.rm),
  cat: Object.assign({}, cat, {
    async run(ctx, args) {
      await cat.run(ctx, args);
      if (args.some((p) => questOnCat(ctx.state, ctx.fs, p))) {
        ctx.out('★ ★ ★  КВЕСТ ПРОЙДЕН — ПАСПОРТ НАЙДЕН  ★ ★ ★', 'accent');
      }
    }
  })
}, funCommands, questCommands);
