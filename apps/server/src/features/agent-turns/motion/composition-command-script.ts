export const script = `
import { createHash, randomUUID } from "node:crypto";
import { rename, rm, writeFile, readFile, link } from "node:fs/promises";
function parseCommand(action, ...args) {
  const [first, second, third, extra] = args;
  switch (action) {
    case "list": return { action };
    case "list_scenes": return { action, extra: first };
    case "add_scene": return { action, duration:Number(first), after:second, name:third, extra };
    case "remove_scene": return { action, scene:first, extra:second };
    case "set_scene_duration": return { action, scene:first, duration:Number(second), extra:third };
  }
  const [kind, scene, entry, transition, timing, easing] = args;
  const duration = kind === "transition" ? timing : transition;
  const effect = kind === "transition" ? transition : entry;
  return {
    action, kind, scene, effect: effect === "none" ? null : effect,
    ...(kind === "transition" && { from: entry }),
    ...(duration && { duration: Number(duration) }),
    easing: kind === "transition" ? easing : timing,
  };
}
const payload = parseCommand(...Bun.argv.slice(2));
const id = randomUUID();
const request = new URL(id + ".request.json", import.meta.url);
const pending = new URL(id + ".tmp", import.meta.url);
const response = new URL(id + ".response.json", import.meta.url);
// Keep the same operation across process retries until the response is acknowledged.
let ticket;
const prepared = new URL(id + ".ticket.tmp", import.meta.url);
try {
  if(payload.action==="add_scene"){
    const key=createHash("sha256").update(JSON.stringify(payload)).digest("hex");
    ticket=new URL(key+".unconfirmed",import.meta.url);
    try {
      await writeFile(prepared,id,{flag:"wx"});
      await link(prepared,ticket);
      payload.operationId=id;
    } catch(error) {
      if(error.code!=="EEXIST") throw error;
      payload.operationId=await readFile(ticket,"utf8");
    }
  }
  await Bun.write(pending, JSON.stringify(payload));
  await rename(pending, request);
  const deadline = Date.now() + 15000;
  while (!(await Bun.file(response).exists())) {
    if (!(await Bun.file(import.meta.path).exists()) || Date.now() >= deadline)
      throw new Error("Bestgen не вернул ответ на команду.");
    await Bun.sleep(125);
  }
  const result = await Bun.file(response).json();
  console.log(JSON.stringify(result, null, 2));
  if(ticket && await readFile(ticket,"utf8").catch(()=>null)===payload.operationId)
    await rm(ticket,{force:true});
  if (result.error) process.exitCode = 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await Promise.all([request, pending, response, prepared].map((path) => rm(path, { force: true }).catch(() => undefined)));
}
`;
