import {expect,it} from 'vitest';
import {foreground,normalizePersonalStyle} from './personal';
it('rejects CSS injection and invalid font sizes',()=>{expect(normalizePersonalStyle({fontSize:999,accent:'red;url(x)',background:'javascript:'})).toEqual({fontSize:16,mobileFontSize:14,accent:null,background:null})});
it('chooses contrasting text',()=>{expect(foreground('#ffffff')).toBe('#000000');expect(foreground('#000000')).toBe('#ffffff')});

it('defaults phones to compact and accepts independent mobile sizes',()=>{expect(normalizePersonalStyle({fontSize:18}).mobileFontSize).toBe(14);expect(normalizePersonalStyle({fontSize:18,mobileFontSize:12}).mobileFontSize).toBe(12);expect(normalizePersonalStyle({mobileFontSize:99}).mobileFontSize).toBe(14)});
