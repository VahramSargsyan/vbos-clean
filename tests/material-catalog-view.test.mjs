import test from 'node:test';
import assert from 'node:assert/strict';
import {materialCatalogMarkup} from '../public/material-catalog-view.mjs';
const m={material_id:'MAT-2099-0001',name:'<script>unsafe</script>',base_unit:'шт',system_code:'WATER',status:'active',revision:1};
test('catalog escapes names, shows filters, cursor and writer fence',()=>{
 const html=materialCatalogMarkup({authority:'BLOCKED',loaded:true,items:[m],nextCursor:'MAT-2099-0001',filters:{q:'"><img src=x>',status:'active'}});
 assert.match(html,/Каталог доступен для просмотра/);
 assert.match(html,/data-mat-open="MAT-2099-0001"/);
 assert.match(html,/data-mat-more/);
 assert.match(html,/name="manufacturing"/);
 assert.ok(!html.includes('<script>'));
 assert.ok(!html.includes('<img src=x>'));
});
test('detail exposes historic links and exact acquisition price ratio without market-price claim',()=>{
 const base={material:m,requestedId:'MAT-2099-0002',section:'prices',items:[{document_date:'2099-01-01',supplier_name:'Sample',purchase_id:'synthetic',price_numerator:'12',price_denominator:'6',currency:'AMD',base_unit:'шт'}],nextCursor:'test'};
 const html=materialCatalogMarkup({detail:base});
 assert.match(html,/Запрошенный исторический ID/);assert.match(html,/MAT-2099-0002/);
 assert.match(html,/12 \/ 6 AMD \/ шт/);assert.match(html,/не актуальный рыночный прайс/);assert.match(html,/data-mat-detail-more/);
 assert.ok(!html.includes('<script>'));
});

test('material card is one native keyboard-accessible button with no separate open control',()=>{
 const html=materialCatalogMarkup({authority:'CLEAN',loaded:true,items:[m]});
 assert.match(html,/<button type="button" class="material-catalog-item" data-mat-open="MAT-2099-0001"><span class="material-catalog-item-info">/);
 assert.match(html,/class="material-catalog-chevron" aria-hidden="true"/);
 assert.equal((html.match(/data-mat-open=/g)||[]).length,1);
 assert.doesNotMatch(html,/>Открыть<|<script>/);
 assert.match(materialCatalogMarkup({authority:'CLEAN',loading:true,items:[m]}),/data-mat-open="MAT-2099-0001" disabled/);
});
