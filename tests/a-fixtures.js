var A=require('../modules/a/aggregate.js');
// Replace the synthetic self-report with trusted synthetic evidence, then run real A/C.
exports.trusted=function(published,id){
  var body=JSON.parse(JSON.stringify(published.snapshot));
  body.snapshot_id=id || 'trusted';
  var ws=A.createWorkspace();
  body.items.forEach(function(item){delete item.fee.source_ref.self_reported;item.fee.source_ref.label='Synthetic verified evidence';item.fee.source_ref.url='https://example.test/synthetic';A.ingest(ws,item.fee);});
  body.items=body.items.map(function(item){return {fee_id:item.fee_id,item_version:item.item_version};});
  return A.publish(ws,body);
};
