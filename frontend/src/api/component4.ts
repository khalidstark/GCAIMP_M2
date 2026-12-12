import type { ToolRow } from '../types/component4';
import { send } from './component5';

// Calls to InnovationController (/api/innovation/...). `send` adds the sign-in cookie and turns a
// failed response into an ApiError carrying the server's message, reason and fix steps.
// Later steps add one function here per new endpoint.
export const component4Api = {
  tools: () => send<ToolRow[]>('/innovation/tools'),
};
