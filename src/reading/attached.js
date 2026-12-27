// Матрица, подключённая к книге (render --matrix). Обычный render её не подключает.
                                                

                                                                              // dir — куда писать книгу; page — от неё до e2e.html
let current                      ;
export const attach = (x          ) => { current = x; };
export const attached = () => current;
