// Как вызвать маршрут, который пишет проект; ожидания — из сценариев команды.
export default { routes: { 'POST /import/docs': { status: 201, request: (a: any) => ({ headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: a.args.title }) }) } } };
