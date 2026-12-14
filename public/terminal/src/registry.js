// Все команды в одной таблице. help строится из неё же, поэтому список всегда честный.
import { baseCommands } from './commands.js';

export const allCommands = Object.assign(Object.create(null), baseCommands);
