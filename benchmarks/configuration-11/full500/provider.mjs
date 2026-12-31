import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { config } from '../route.mjs';

export async function connect(settings) {
  let client, cloud;
  const options = {timeoutMs:config.timeoutMs, outputSchema:config.schema};
  if (settings.mode !== 'codex') {
    const url = new URL(settings.url);
    if (!settings.model || !['localhost','127.0.0.1','[::1]'].includes(url.hostname) ||
        url.protocol !== 'http:' || url.username || url.password || url.search || url.hash)
      throw Error('Set LOCAL_MODEL and use a loopback HTTP LOCAL_URL');
    const {OpenAICompatibleProviderClient} = await import('../../../src/control/openai-compatible-provider.ts');
    client = new OpenAICompatibleProviderClient({id:'hp',kind:'local',wireApi:'chat-completions',baseUrl:url.href});
  }
  if (settings.mode !== 'local') {
    if (!settings.codex) throw Error('Set CODEX_MODEL');
    cloud = (await import('../../../src/control/codex-exec-provider.ts')).runCodexExec;
  }
  return async (stage, instruction) => {
    if (stage === 'fallback' || stage === 'codex') {
      const cwd = mkdtempSync(join(tmpdir(),'ac500-'));
      try {
        const result = await cloud({...options,command:'codex',cwd,modelId:settings.codex,instruction,grantedToolIds:[]});
        return result.finalMessage;
      } finally { rmSync(cwd,{recursive:true,force:true}); }
    }
    const result = await client.invoke({id:'q4',provider:'hp',providerModel:settings.model},
      instruction,{...options,maximumOutputTokens:config.maximumOutputTokens,structured:true});
    return result.output;
  };
}
