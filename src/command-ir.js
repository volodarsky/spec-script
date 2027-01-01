// Граница между краткими формами TypeSpec (и IR до 0.21) и планом команды.
// В плане нет отдельного пути исполнения для @to, @keepStatus или одного @creates.
                                      

export const IR_VERSION = 1;
                                                                         
                             
                           
                          
                                                                    
                                        
                          
                      
                                                                    
                                            
                                     
                                        
  

                       
                                    
                                                    
                                          
                                                                                          
                                                 
  
                                                                                                             
                      
                                                                          
                
                                               
                  
                               
                     
                        
                            
  
                       
                                                                  
                                                                                              
                                                                                
                                                                                                                                               
                                                                                                                               
                       
                                                                                                                                        
                                                     
                                                                                                    
                                                                                                                                                               
                                     
                     
                                       
                                                                                                                
                            
                                                                                         
                                                    
                                                                                                    
                                                                                                                
                                                                                                                  
                                  
                                                                                                               
                                                                                                                                  
                     
  

                                                                         
                                
                                          
  
                                                                                                                  
                             
  

const list =    (value          )      => value === undefined ? [] : Array.isArray(value) ? value : [value];

export function normalizeCommand(input              )          {
  const { branches, to, emits, set, creates, ...command } = input;
  const choices                  = branches ?? [{ to, emits, set, creates }];
  const plan = choices.map((b)         => {
    // @rule разворачивается на месте: общие creates у разных веток не должны делить объекты.
    const shared = branches && creates ? structuredClone(list(creates)) : [];
    const writes = branches && set ? { ...set, ...b.set } : b.set;
    return {
      ...(b.name !== undefined && { name: b.name }),
      ...(b.when !== undefined && { when: b.when }),
      ...(b.to !== undefined && { to: b.to }),
      ...(writes && { set: writes }),
      emits: branches && emits ? [...new Set([...emits, ...(b.emits ?? [])])] : b.emits ?? [],
      creates: [...shared, ...list(b.creates)],
      invokes: b.invokes ?? [],
      invokesEach: list(b.invokesEach),
    };
  });
  return { ...command, branches: plan };
}
