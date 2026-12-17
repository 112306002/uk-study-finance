/** A shared handoff contract; no dispatch or external calls. */
(function(root,factory){
  if(typeof module === "object" && module.exports) module.exports=factory(require("../../shared/contract.js"));
  else root.AHandoff=factory(root.Contract);
})(typeof globalThis !== "undefined" ? globalThis : this,function(Contract){
  "use strict";
  return {validateEnvelope:Contract.validateEnvelope};
});
