const base="https://cdn.jsdelivr.net/pyodide/v0.27.7/full/";
let runtimePromise, queue=Promise.resolve();
function runtime() {
  if (!runtimePromise) runtimePromise=(async()=>{
    postMessage({status:"Loading Scientific Runtime. First Load May Take A Minute."});
    importScripts(base+"pyodide.js");
    const py=await loadPyodide({indexURL:base});
    await py.loadPackage(["numpy","scipy","pandas","micropip"]);
    await py.runPythonAsync("import micropip\nawait micropip.install('openpyxl')");
    for (const file of ["zscan_models.py","engine.py"]) {
      const response=await fetch(new URL(file,self.location.href));
      if (!response.ok) throw Error("Could Not Load "+file);
      py.FS.writeFile(file,await response.text());
    }
    await py.runPythonAsync("import sys\nsys.path.insert(0, '.')\nimport engine");
    postMessage({status:"Scientific Runtime Ready."});
    return py;
  })().catch(e=>{runtimePromise=null; throw e;});
  return runtimePromise;
}
self.onmessage=({data:{id,path,body}})=>{
  queue=queue.then(async()=>{
    try {
      const py=await runtime();
      py.globals.set("payload_json",JSON.stringify(body));
      py.globals.set("operation",path);
      const result=await py.runPythonAsync(`
payload = __import__('json').loads(payload_json)
if operation == 'scan':
    answer = engine.fit_scan(payload)
elif operation == 'preview':
    answer = engine.evaluate(payload['session'], payload['values'])
elif operation == 'import':
    imported = engine.web_session(payload['session'])
    answer = dict(session=imported, **engine.evaluate(imported, imported['web_values']))
else:
    raise ValueError('Unknown operation')
__import__('json').dumps(answer, allow_nan=False)
`);
      postMessage({id,result:JSON.parse(result)});
    } catch (error) { postMessage({id,error:String(error)}); }
  });
};
