import {test} from 'node:test';
import assert from 'node:assert/strict';
import {profilePreview} from './profilePreview';
const partial = {id:17, firebaseUid:'owner',profileNeedsHydration:true,displayName:'Amin',role:'admin',manat:90};
test('partial cached profile exposes display fields only',()=>{
  assert.deepEqual(profilePreview(partial,'owner','17'),{id:'17',name:'Amin',handle:'',bio:''});
});
test('preview rejects account changes, restrictions and malformed IDs',()=>{
  assert.equal(profilePreview(partial,'other','17'),null);
  assert.equal(profilePreview(partial,'owner','18'),null);
  assert.equal(profilePreview({...partial,banned:true},'owner','17'),null);
  assert.equal(profilePreview({...partial,id:'bad'},'owner',''),null);
});
