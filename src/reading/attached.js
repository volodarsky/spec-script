// Прогоны, подключённые к книге: матрица (render --matrix) и обмен между сервисами (render --services), замеры SQL (render --cost). Обычный render её не подключает.
                                                

                                                                                                                                                       // dir — куда писать книгу; page — от неё до e2e.html; pages — страницы вместо out/*.md; costs — замеры SQL по команде
let current                      ;
export const attach = (x          ) => { current = x; };
export const attached = () => current;
