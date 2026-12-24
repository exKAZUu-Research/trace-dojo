import { bindBashTuBeginner1 } from '../catalog/bash/tuBeginner1/manifest';
import { bindBashTuBeginner2 } from '../catalog/bash/tuBeginner2/manifest';
import { bindCTuBeginner1 } from '../catalog/c/tuBeginner1/manifest';
import { bindCTuBeginner2 } from '../catalog/c/tuBeginner2/manifest';
import { bindDartTuBeginner1 } from '../catalog/dart/tuBeginner1/manifest';
import { bindDartTuBeginner2 } from '../catalog/dart/tuBeginner2/manifest';
import { bindGoTuBeginner1 } from '../catalog/go/tuBeginner1/manifest';
import { bindGoTuBeginner2 } from '../catalog/go/tuBeginner2/manifest';
import { bindHaskellTuBeginner1 } from '../catalog/haskell/tuBeginner1/manifest';
import { bindHaskellTuBeginner2 } from '../catalog/haskell/tuBeginner2/manifest';
import { bindTest } from '../catalog/java/test/manifest';
import { bindTuBeginner1 } from '../catalog/java/tuBeginner1/manifest';
import { bindTuBeginner2 } from '../catalog/java/tuBeginner2/manifest';
import { bindJavascriptBasics } from '../catalog/javascript/basics/manifest';
import { bindKotlinTuBeginner1 } from '../catalog/kotlin/tuBeginner1/manifest';
import { bindKotlinTuBeginner2 } from '../catalog/kotlin/tuBeginner2/manifest';
import { bindPhpTuBeginner1 } from '../catalog/php/tuBeginner1/manifest';
import { bindPhpTuBeginner2 } from '../catalog/php/tuBeginner2/manifest';
import { bindPythonTuBeginner1 } from '../catalog/python/tuBeginner1/manifest';
import { bindPythonTuBeginner2 } from '../catalog/python/tuBeginner2/manifest';
import { bindRubyTuBeginner1 } from '../catalog/ruby/tuBeginner1/manifest';
import { bindRubyTuBeginner2 } from '../catalog/ruby/tuBeginner2/manifest';
import { bindRustTuBeginner1 } from '../catalog/rust/tuBeginner1/manifest';
import { bindRustTuBeginner2 } from '../catalog/rust/tuBeginner2/manifest';
import { bindTypeScriptTuBeginner1 } from '../catalog/typescript/tuBeginner1/manifest';
import { bindTypeScriptTuBeginner2 } from '../catalog/typescript/tuBeginner2/manifest';
import { bindZigTuBeginner1 } from '../catalog/zig/tuBeginner1/manifest';
import { bindZigTuBeginner2 } from '../catalog/zig/tuBeginner2/manifest';
import type { ConfiguredLectureIds } from './manifest';

const binders = [
  bindTuBeginner1,
  bindTuBeginner2,
  bindTest,
  bindJavascriptBasics,
  bindPythonTuBeginner1,
  bindPythonTuBeginner2,
  bindRustTuBeginner1,
  bindRustTuBeginner2,
  bindTypeScriptTuBeginner1,
  bindTypeScriptTuBeginner2,
  bindKotlinTuBeginner1,
  bindKotlinTuBeginner2,
  bindPhpTuBeginner1,
  bindPhpTuBeginner2,
  bindHaskellTuBeginner1,
  bindHaskellTuBeginner2,
  bindBashTuBeginner1,
  bindBashTuBeginner2,
  bindCTuBeginner1,
  bindCTuBeginner2,
  bindRubyTuBeginner1,
  bindRubyTuBeginner2,
  bindDartTuBeginner1,
  bindDartTuBeginner2,
  bindZigTuBeginner1,
  bindZigTuBeginner2,
  bindGoTuBeginner1,
  bindGoTuBeginner2,
];
type Course = ReturnType<(typeof binders)[number]>;
export type CourseId = Course['id'];

export function bindCourses(config: ConfiguredLectureIds): Course[] {
  return binders.map((bind) => bind(config));
}
