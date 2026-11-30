<template>
  <div class="page">
    <el-card v-if="state.user?.role !== 'teacher'">
      <p class="hint">仅教师账号可访问教师管理。</p>
      <el-button type="primary" @click="go('home')">返回首页</el-button>
    </el-card>

    <template v-else>
      <div class="row-between" style="margin-bottom:8px">
        <b>教师管理</b>
      </div>
      <el-tabs v-model="tab">
        <el-tab-pane label="学生统计" name="students">
          <el-card>
            <div class="row-between" style="margin-bottom:8px">
              <b>我的学员</b>
              <el-button size="small" @click="loadStudents">刷新</el-button>
            </div>
            <el-table :data="students" border @row-click="openStudent">
              <el-table-column prop="id" label="ID" width="70" />
              <el-table-column prop="username" label="用户名" min-width="120" />
              <el-table-column label="创建时间" min-width="170">
                <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
              </el-table-column>
              <el-table-column label="练习时长" width="110">
                <template #default="{ row }">{{ fmtDuration(row.totalDurationMs) }}</template>
              </el-table-column>
              <el-table-column prop="totalNotes" label="音符总数" width="90" />
              <el-table-column prop="correctNotes" label="正确音符" width="90" />
              <el-table-column label="准确率" width="100">
                <template #default="{ row }">{{ row.accuracy == null ? '—' : (row.accuracy * 100).toFixed(1) + '%' }}</template>
              </el-table-column>
              <el-table-column label="五线谱" width="100">
                <template #default="{ row }">{{ modeCell(row.byMode?.staff) }}</template>
              </el-table-column>
              <el-table-column label="功能谱" width="100">
                <template #default="{ row }">{{ modeCell(row.byMode?.chord) }}</template>
              </el-table-column>
              <el-table-column label="音阶" width="100">
                <template #default="{ row }">{{ modeCell(row.byMode?.scale) }}</template>
              </el-table-column>
              <el-table-column label="音程" width="100">
                <template #default="{ row }">{{ modeCell(row.byMode?.interval) }}</template>
              </el-table-column>
            </el-table>
            <p class="hint" style="margin-top:8px">点击行查看该学员练习明细。</p>
          </el-card>
        </el-tab-pane>

        <el-tab-pane label="练习布置" name="assignments">
          <el-card>
            <div class="row-between" style="margin-bottom:8px">
              <b>练习布置</b>
              <el-button size="small" type="primary" :loading="savingAssign" @click="saveAssignments">保存布置</el-button>
            </div>
            <div class="row-between" style="margin-bottom:12px">
              <el-radio-group v-model="scopeType" @change="onScopeChange">
                <el-radio-button value="group">全组默认</el-radio-button>
                <el-radio-button value="student">选择学员</el-radio-button>
              </el-radio-group>
              <el-select v-if="scopeType === 'student'" v-model="selectedStudentId" placeholder="选择学员" class="assign-student-select" style="width:200px" @change="onScopeChange">
                <el-option v-for="s in students" :key="s.id" :label="s.username" :value="s.id" />
              </el-select>
            </div>
            <div class="assign-items">
              <div v-if="!assignItems.length" class="hint">当前范围暂无布置项。</div>
              <div v-for="(item, i) in assignItems" :key="item.kind + '-' + (item.id ?? i)" class="assign-row">
                <el-tag v-if="item.kind === 'plan'" type="primary" plain>{{ modeName(item.mode) }} · {{ planSummary(item.mode, item.settings) }}</el-tag>
                <el-tag v-else type="warning" plain>{{ modeName(item.mode) }} · {{ questionTitle(item) }}</el-tag>
                <el-button size="small" type="danger" @click="removeAssignItem(i)">移除</el-button>
              </div>
            </div>
            <el-divider />
            <p class="hint" style="margin-bottom:8px">添加布置项：</p>
            <div class="row-between" style="margin-bottom:8px">
              <el-select v-model="assignAddMode" class="assign-mode-select" style="width:140px">
                <el-option label="五线谱" value="staff" />
                <el-option label="功能谱" value="chord" />
                <el-option label="音阶" value="scale" />
                <el-option label="音程" value="interval" />
                <el-option label="音程与和弦" value="recognize" />
              </el-select>
              <el-radio-group v-model="assignAddKind">
                <el-radio-button value="bank">从题库勾选</el-radio-button>
                <el-radio-button value="plan">新建方案项</el-radio-button>
              </el-radio-group>
            </div>
            <div v-if="assignAddKind === 'bank'" class="bank-pick-list">
              <div v-for="q in assignBankOptions" :key="q.id" class="bank-pick-row">
                <span>{{ questionTitle(q) }}</span>
                <el-button size="small" @click="addBankItem(q)">添加</el-button>
              </div>
              <p v-if="!assignBankOptions.length" class="hint">该模式下暂无题库题目，请先在「题库管理」添加。</p>
            </div>
            <div v-else class="plan-form">
              <el-form inline>
                <el-form-item label="题目数量">
                  <el-input-number v-model="planCount" :min="5" :max="20" />
                </el-form-item>
                <el-form-item v-if="assignAddMode === 'recognize'" label="题型">
                  <el-radio-group v-model="planType">
                    <el-radio value="interval">音程</el-radio>
                    <el-radio value="triad">三和弦</el-radio>
                    <el-radio value="seventh">四和弦</el-radio>
                  </el-radio-group>
                </el-form-item>
                <el-form-item v-if="assignAddMode === 'staff' || assignAddMode === 'interval' || (assignAddMode === 'recognize' && planType === 'interval')" label="难度">
                  <el-radio-group v-model="planDifficulty">
                    <el-radio value="basic">基础</el-radio>
                    <el-radio value="entry">入门</el-radio>
                    <el-radio value="advanced">进阶</el-radio>
                  </el-radio-group>
                </el-form-item>
              </el-form>
              <div v-if="assignAddMode === 'chord'" class="check-block">
                <p class="hint">和弦品质（至少选 1 种）：</p>
                <el-checkbox-group v-model="planQualities">
                  <el-checkbox v-for="q in QUALITIES" :key="q.suffix" :value="q.suffix">{{ q.label }}</el-checkbox>
                </el-checkbox-group>
              </div>
              <div v-if="assignAddMode === 'scale'" class="check-block">
                <p class="hint">音阶类别（至少选 1 类）：</p>
                <el-checkbox-group v-model="planCategories">
                  <el-checkbox v-for="c in CATEGORIES" :key="c.value" :value="c.value">{{ c.label }}</el-checkbox>
                </el-checkbox-group>
              </div>
              <el-button size="small" type="primary" @click="addPlanItem">添加方案项</el-button>
            </div>
          </el-card>
        </el-tab-pane>

        <el-tab-pane label="题库管理" name="bank">
          <el-card>
            <div class="row-between" style="margin-bottom:8px">
              <b>题库（全校共享）</b>
              <div style="display:flex;align-items:center;gap:8px">
                <el-select v-model="bankFilterMode" placeholder="全部模式" clearable style="width:140px">
                  <el-option label="五线谱" value="staff" />
                  <el-option label="功能谱" value="chord" />
                  <el-option label="音阶" value="scale" />
                  <el-option label="音程" value="interval" />
                  <el-option label="音程与和弦" value="recognize" />
                </el-select>
                <el-button size="small" type="primary" @click="openBankDialog">添加题目</el-button>
                <input ref="xmlInput" type="file" accept=".xml,.musicxml,text/xml" style="display:none" @change="onXmlPicked" />
                <el-button size="small" @click="xmlInput.click()">上传乐谱 XML</el-button>
              </div>
            </div>
            <el-table :data="filteredBank" border>
              <el-table-column prop="id" label="ID" width="70" />
              <el-table-column label="模式" width="90">
                <template #default="{ row }">{{ modeName(row.mode) }}</template>
              </el-table-column>
              <el-table-column label="题目" min-width="240">
                <template #default="{ row }">{{ questionTitle(row) }}</template>
              </el-table-column>
              <el-table-column label="创建时间" min-width="170">
                <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
              </el-table-column>
              <el-table-column label="操作" width="90">
                <template #default="{ row }">
                  <el-button v-if="row.teacherId === state.user?.id" size="small" type="danger" @click="deleteBankQuestion(row)">删除</el-button>
                  <span v-else class="hint">共享</span>
                </template>
              </el-table-column>
            </el-table>
          </el-card>
        </el-tab-pane>

        <el-tab-pane label="邀请码" name="codes">
          <el-card>
            <div class="row-between" style="margin-bottom:8px">
              <b>我的学生邀请码</b>
              <span>剩余配额：{{ quotaText }}</span>
            </div>
            <div class="row-between" style="margin-bottom:12px">
              <el-input-number v-model="codeMaxUses" :min="1" :max="10000" />
              <el-date-picker
                v-model="codeExpiresPicker"
                type="datetime"
                placeholder="过期时间（可选）"
                value-format="x"
              />
              <el-button type="primary" :loading="loadingCodes" @click="createCode">生成学生码</el-button>
            </div>
            <el-table :data="codes" border>
              <el-table-column prop="code" label="邀请码" min-width="200" />
              <el-table-column prop="maxUses" label="最大使用" width="100" />
              <el-table-column prop="usedCount" label="已用" width="80" />
              <el-table-column label="过期时间" min-width="180">
                <template #default="{ row }">{{ fmtTime(row.expiresAt) }}</template>
              </el-table-column>
              <el-table-column label="创建时间" min-width="180">
                <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
              </el-table-column>
              <el-table-column label="操作" width="90">
                <template #default="{ row }">
                  <el-button size="small" type="danger" @click="deleteCode(row)">删除</el-button>
                </template>
              </el-table-column>
            </el-table>
          </el-card>
        </el-tab-pane>

        <el-tab-pane label="错题集" name="wrongbook">
          <el-card>
            <div class="row-between" style="margin-bottom:8px">
              <b>学员错题</b>
              <div class="row-between">
                <el-select v-model="wbStudentId" clearable placeholder="全部学员" style="width:160px" @change="loadWrongAnswers">
                  <el-option v-for="s in students" :key="s.id" :label="s.username" :value="s.id" />
                </el-select>
                <el-select v-model="wbMode" clearable placeholder="全部模式" style="width:150px" @change="loadWrongAnswers">
                  <el-option label="五线谱" value="staff" />
                  <el-option label="功能谱" value="chord" />
                  <el-option label="音阶" value="scale" />
                  <el-option label="音程" value="interval" />
                  <el-option label="音程与和弦" value="recognize" />
                </el-select>
                <el-button size="small" @click="loadWrongAnswers">刷新</el-button>
              </div>
            </div>
            <el-table :data="wrongAnswers" border>
              <el-table-column label="学员" min-width="110">
                <template #default="{ row }">{{ studentName(row) }}</template>
              </el-table-column>
              <el-table-column label="模式" width="110">
                <template #default="{ row }"><el-tag>{{ modeName(row.mode) }}</el-tag></template>
              </el-table-column>
              <el-table-column label="题目内容" min-width="220">
                <template #default="{ row }">{{ questionTitle({ mode: row.mode, prompt: row.prompt }) }}</template>
              </el-table-column>
              <el-table-column label="学生答案" min-width="150">
                <template #default="{ row }">{{ wrongAnswerText(row) }}</template>
              </el-table-column>
              <el-table-column label="正确答案" min-width="170">
                <template #default="{ row }">{{ rightAnswerText(row) }}</template>
              </el-table-column>
              <el-table-column label="记录时间" min-width="160">
                <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
              </el-table-column>
              <el-table-column label="操作" width="90">
                <template #default="{ row }">
                  <el-button size="small" type="danger" @click="deleteWrongAnswer(row)">删除</el-button>
                </template>
              </el-table-column>
              <template #empty><el-empty description="暂无错题记录" /></template>
            </el-table>
          </el-card>
        </el-tab-pane>
      </el-tabs>

      <el-dialog v-model="studentDialog" :title="detailUser ? detailUser.username + ' 的练习明细' : '练习明细'" width="80%">
        <el-table :data="studentExercises" border>
          <el-table-column prop="id" label="ID" width="70" />
          <el-table-column label="模式" width="90">
            <template #default="{ row }">{{ modeName(row.mode) }}</template>
          </el-table-column>
          <el-table-column label="设置" min-width="180">
            <template #default="{ row }">{{ settingsText(row.settings) }}</template>
          </el-table-column>
          <el-table-column prop="totalNotes" label="音符总数" width="90" />
          <el-table-column prop="correctNotes" label="正确音符" width="90" />
          <el-table-column label="准确率" width="90">
            <template #default="{ row }">{{ (row.correctNotes / (row.totalNotes || 1) * 100).toFixed(1) }}%</template>
          </el-table-column>
          <el-table-column label="时长" width="100">
            <template #default="{ row }">{{ fmtDuration(row.durationMs) }}</template>
          </el-table-column>
          <el-table-column label="创建时间" min-width="170">
            <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
          </el-table-column>
        </el-table>
      </el-dialog>

      <el-dialog v-model="bankDialog" title="添加题目" width="580px">
        <el-form label-width="100px">
          <el-form-item label="练习模式">
            <el-radio-group v-model="bankMode">
              <el-radio-button value="staff">五线谱</el-radio-button>
              <el-radio-button value="chord">功能谱</el-radio-button>
              <el-radio-button value="scale">音阶</el-radio-button>
              <el-radio-button value="interval">音程</el-radio-button>
              <el-radio-button value="recognize">音程与和弦</el-radio-button>
            </el-radio-group>
          </el-form-item>

          <template v-if="bankMode === 'staff'">
            <el-form-item label="题型">
              <el-radio-group v-model="bankForm.staffType">
                <el-radio value="note">单音</el-radio>
                <el-radio value="chord">和弦</el-radio>
              </el-radio-group>
            </el-form-item>
            <template v-if="bankForm.staffType === 'note'">
              <el-form-item label="音高">
                <div class="pitch-row">
                  <el-select v-model="bankForm.noteStep" style="width:80px">
                    <el-option v-for="s in STEPS" :key="s" :label="s" :value="s" />
                  </el-select>
                  <el-select v-model="bankForm.noteAlter" style="width:90px">
                    <el-option v-for="a in ALTERS" :key="a" :label="alterLabel(a)" :value="a" />
                  </el-select>
                  <span>八度</span>
                  <el-input-number v-model="bankForm.noteOctave" :min="2" :max="6" />
                </div>
              </el-form-item>
            </template>
            <template v-else>
              <el-form-item label="和弦音符">
                <div>
                  <div v-for="(n, i) in bankForm.chordNotes" :key="i" class="pitch-row" style="margin-bottom:6px">
                    <el-select v-model="n.step" style="width:80px">
                      <el-option v-for="s in STEPS" :key="s" :label="s" :value="s" />
                    </el-select>
                    <el-select v-model="n.alter" style="width:90px">
                      <el-option v-for="a in ALTERS" :key="a" :label="alterLabel(a)" :value="a" />
                    </el-select>
                    <span>八度</span>
                    <el-input-number v-model="n.octave" :min="2" :max="6" />
                    <el-button size="small" :disabled="bankForm.chordNotes.length <= 2" @click="bankForm.chordNotes.splice(i, 1)">移除</el-button>
                  </div>
                  <el-button size="small" :disabled="bankForm.chordNotes.length >= 10" @click="bankForm.chordNotes.push({ step: 'C', alter: 0, octave: 4 })">添加音</el-button>
                </div>
              </el-form-item>
            </template>
          </template>

          <template v-else-if="bankMode === 'chord'">
            <el-form-item label="题型">
              <el-radio-group v-model="bankForm.chordType">
                <el-radio value="symbol">和弦符号</el-radio>
                <el-radio value="custom">自定义</el-radio>
              </el-radio-group>
            </el-form-item>
            <template v-if="bankForm.chordType === 'symbol'">
              <el-form-item label="根音">
                <el-select v-model="bankForm.rootName" style="width:120px">
                  <el-option v-for="r in CHORD_ROOTS" :key="r.name" :label="r.name" :value="r.name" />
                </el-select>
              </el-form-item>
              <el-form-item label="品质">
                <el-select v-model="bankForm.suffix" style="width:200px">
                  <el-option v-for="q in QUALITIES" :key="q.suffix" :label="q.label" :value="q.suffix" />
                </el-select>
              </el-form-item>
            </template>
            <template v-else>
              <el-form-item label="符号">
                <el-input v-model="bankForm.customSymbol" maxlength="16" placeholder="如 C9sus4" />
              </el-form-item>
              <el-form-item label="中文名">
                <el-input v-model="bankForm.customNameZh" maxlength="16" placeholder="如 C 九挂四" />
              </el-form-item>
              <el-form-item label="组成音级">
                <div>
                  <div v-for="(p, i) in bankForm.customPcs" :key="i" class="pitch-row" style="margin-bottom:6px">
                    <el-select v-model="p.step" style="width:80px">
                      <el-option v-for="s in STEPS" :key="s" :label="s" :value="s" />
                    </el-select>
                    <el-select v-model="p.alter" style="width:90px">
                      <el-option v-for="a in ALTERS" :key="a" :label="alterLabel(a)" :value="a" />
                    </el-select>
                    <el-button size="small" :disabled="bankForm.customPcs.length <= 3" @click="bankForm.customPcs.splice(i, 1)">移除</el-button>
                  </div>
                  <el-button size="small" :disabled="bankForm.customPcs.length >= 7" @click="bankForm.customPcs.push({ step: 'C', alter: 0 })">添加音级</el-button>
                </div>
              </el-form-item>
            </template>
          </template>

          <template v-else-if="bankMode === 'scale'">
            <el-form-item label="根音">
              <el-select v-model="bankForm.rootName" style="width:120px">
                <el-option v-for="r in CHORD_ROOTS" :key="r.name" :label="r.name" :value="r.name" />
              </el-select>
            </el-form-item>
            <el-form-item label="类别">
              <el-select v-model="bankForm.category" style="width:200px">
                <el-option v-for="c in CATEGORIES" :key="c.value" :label="c.label" :value="c.value" />
              </el-select>
            </el-form-item>
          </template>

          <template v-else-if="bankMode === 'interval'">
            <el-form-item label="根音">
              <el-select v-model="bankForm.rootName" style="width:120px">
                <el-option v-for="r in CHORD_ROOTS" :key="r.name" :label="r.name" :value="r.name" />
              </el-select>
            </el-form-item>
            <el-form-item label="音程">
              <el-select v-model="bankForm.intervalName" style="width:200px">
                <el-option v-for="n in INTERVAL_NAMES" :key="n" :label="n" :value="n" />
              </el-select>
            </el-form-item>
            <el-form-item label="方向">
              <el-radio-group v-model="bankForm.direction">
                <el-radio value="up">上行</el-radio>
                <el-radio value="down">下行</el-radio>
              </el-radio-group>
            </el-form-item>
          </template>

          <template v-else>
            <el-form-item label="谱面编辑器">
              <RecognizeStaffEditor v-model:notes="bankForm.recNotes" />
            </el-form-item>
            <el-form-item label="推导预览">
              <span>{{ recognizePreview }}</span>
            </el-form-item>
          </template>
        </el-form>
        <template #footer>
          <el-button @click="bankDialog = false">取消</el-button>
          <el-button type="primary" :loading="bankLoading" @click="submitBankQuestion">添加</el-button>
        </template>
      </el-dialog>

      <el-dialog v-model="xmlDialog" title="MusicXML 上传候选" width="720px">
        <p v-if="xmlSkipped" class="hint">已跳过 {{ xmlSkipped }} 个无法识别的音符聚簇。</p>
        <el-table :data="xmlCandidates" border>
          <el-table-column width="60">
            <template #default="{ row }">
              <el-checkbox v-if="row.ok" v-model="row.checked" />
              <span v-else>—</span>
            </template>
          </el-table-column>
          <el-table-column label="音符" min-width="180">
            <template #default="{ row }">{{ (row.notes || []).map(pitchClassLabel).join(' · ') }}</template>
          </el-table-column>
          <el-table-column label="推导结果" min-width="200">
            <template #default="{ row }">
              <span v-if="row.answer && row.answer.intervalName">音程：{{ row.answer.intervalName }}</span>
              <span v-else-if="row.answer && row.answer.symbol">和弦：{{ row.answer.symbol }}</span>
              <span v-else>—</span>
            </template>
          </el-table-column>
          <el-table-column label="状态" min-width="180">
            <template #default="{ row }">
              <el-tag v-if="row.ok" type="success">可导入</el-tag>
              <el-tag v-else type="danger">{{ row.reason || '无法识别' }}</el-tag>
            </template>
          </el-table-column>
        </el-table>
        <template #footer>
          <el-button @click="xmlDialog = false">取消</el-button>
          <el-button type="primary" :loading="xmlImporting" @click="importXmlCandidates">导入勾选项</el-button>
        </template>
      </el-dialog>
    </template>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { api } from '../api.js'
import { state, go } from '../store.js'
import { pitchClassLabel, pitchName, chordIntervalText, recognizePreviewText, recognizeTypeFor } from '../music.js'
import RecognizeStaffEditor from '../components/RecognizeStaffEditor.vue'

const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B']
const ALTERS = [-2, -1, 0, 1, 2]
const CHORD_ROOTS = [
  { name: 'C', step: 'C', alter: 0 },
  { name: 'C#', step: 'C', alter: 1 },
  { name: 'D', step: 'D', alter: 0 },
  { name: 'Eb', step: 'E', alter: -1 },
  { name: 'E', step: 'E', alter: 0 },
  { name: 'F', step: 'F', alter: 0 },
  { name: 'F#', step: 'F', alter: 1 },
  { name: 'G', step: 'G', alter: 0 },
  { name: 'Ab', step: 'A', alter: -1 },
  { name: 'A', step: 'A', alter: 0 },
  { name: 'Bb', step: 'B', alter: -1 },
  { name: 'B', step: 'B', alter: 0 },
]
const QUALITIES = [
  { suffix: '', label: '大三和弦' },
  { suffix: 'm', label: '小三和弦' },
  { suffix: '°', label: '减三和弦' },
  { suffix: '+', label: '增三和弦' },
  { suffix: '7', label: '属七和弦' },
  { suffix: '△7', label: '大七和弦' },
  { suffix: 'm7', label: '小七和弦' },
  { suffix: 'ø7', label: '半减七和弦' },
  { suffix: '°7', label: '减七和弦' },
]
const CATEGORIES = [
  { value: 'major', label: '自然大调' },
  { value: 'naturalMinor', label: '自然小调' },
  { value: 'harmonicMinor', label: '和声小调' },
  { value: 'melodicMinor', label: '旋律小调' },
  { value: 'modes', label: '中古调式' },
  { value: 'wusheng', label: '五声调式' },
  { value: 'qisheng', label: '七声调式' },
]
const INTERVAL_NAMES = [
  '小二度', '大二度', '小三度', '大三度', '纯四度', '三全音', '纯五度', '小六度', '大六度', '小七度', '大七度', '纯八度',
  '小九度', '大九度', '小十度', '大十度', '纯十一度', '增十一度', '纯十二度', '小十三度', '大十三度', '小十四度', '大十四度', '纯十五度',
]
const MODE_NAMES = { staff: '五线谱', chord: '功能谱', scale: '音阶', interval: '音程', recognize: '音程与和弦' }
const DIFF_NAMES = { basic: '基础', entry: '入门', advanced: '进阶' }
const RECOGNIZE_TYPE_NAMES = { interval: '音程', triad: '三和弦', seventh: '四和弦' }
const QUALITY_NAMES = { '': '大三', m: '小三', '°': '减三', '+': '增三', 7: '属七', '△7': '大七', m7: '小七', 'ø7': '半减七', '°7': '减七' }
const CATEGORY_NAMES = {
  major: '自然大调', naturalMinor: '自然小调', harmonicMinor: '和声小调', melodicMinor: '旋律小调',
  modes: '中古调式', wusheng: '五声调式', qisheng: '七声调式',
}

const tab = ref('students')

// 错题集
const wrongAnswers = ref([])
const wbStudentId = ref(null)
const wbMode = ref('')

// 学生统计
const students = ref([])
const studentDialog = ref(false)
const detailUser = ref(null)
const studentExercises = ref([])

// 练习布置
const scopeType = ref('group')
const selectedStudentId = ref(null)
const assignItems = ref([])
const assignAddMode = ref('staff')
const assignAddKind = ref('bank')
const planCount = ref(10)
const planDifficulty = ref('basic')
const planType = ref('interval')
const planQualities = ref(QUALITIES.map((q) => q.suffix))
const planCategories = ref(CATEGORIES.map((c) => c.value))
const savingAssign = ref(false)

// 题库
const bankQuestions = ref([])
const bankFilterMode = ref('')
const bankDialog = ref(false)
const bankMode = ref('staff')
const bankLoading = ref(false)
const bankForm = reactive({
  staffType: 'note',
  noteStep: 'C',
  noteAlter: 0,
  noteOctave: 4,
  chordNotes: [{ step: 'C', alter: 0, octave: 4 }],
  chordType: 'symbol',
  rootName: 'C',
  suffix: '',
  customSymbol: '',
  customNameZh: '',
  customPcs: [{ step: 'C', alter: 0 }],
  category: 'major',
  intervalName: '小二度',
  direction: 'up',
  recNotes: [],
})

// 邀请码
const codes = ref([])
const codeMaxUses = ref(10)
const codeExpiresPicker = ref(null)
const loadingCodes = ref(false)
const lastQuota = ref(null)

// MusicXML 上传
const xmlInput = ref(null)
const xmlDialog = ref(false)
const xmlCandidates = ref([])
const xmlSkipped = ref(0)
const xmlImporting = ref(false)

const recognizePreview = computed(() => recognizePreviewText(bankForm.recNotes))

const quotaText = computed(() => {
  if (state.user && state.user.inviteQuota != null) return state.user.inviteQuota
  if (lastQuota.value != null) return lastQuota.value
  return '—'
})

const assignBankOptions = computed(() => bankQuestions.value.filter((q) => q.mode === assignAddMode.value))
const filteredBank = computed(() =>
  bankFilterMode.value ? bankQuestions.value.filter((q) => q.mode === bankFilterMode.value) : bankQuestions.value
)

function modeName(m) {
  return MODE_NAMES[m] || m
}
function fmtTime(ms) {
  if (!ms) return '永久'
  const d = new Date(Number(ms))
  const p = (n) => String(n).padStart(2, '0')
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes())
}
function fmtDuration(ms) {
  if (!ms) return '0 秒'
  const s = Math.round(ms / 1000)
  return Math.floor(s / 60) + ' 分 ' + (s % 60) + ' 秒'
}
function modeCell(bm) {
  if (!bm || !bm.totalNotes) return '—'
  return (bm.accuracy * 100).toFixed(1) + '% · ' + Math.round(bm.durationMs / 1000) + 's'
}
function settingsText(s) {
  if (!s) return ''
  return JSON.stringify(s)
}
function alterLabel(a) {
  if (a === 0) return '0'
  return a > 0 ? '+' + a : String(a)
}
function planSummary(mode, s) {
  if (!s) return ''
  const parts = []
  if (s.count != null) parts.push(s.count + ' 题')
  if (mode === 'staff' && s.difficulty) parts.push(DIFF_NAMES[s.difficulty] || s.difficulty)
  if (mode === 'chord' && Array.isArray(s.qualities) && s.qualities.length) parts.push(s.qualities.map((q) => QUALITY_NAMES[q] || q).join('/'))
  if (mode === 'scale' && Array.isArray(s.categories) && s.categories.length) parts.push(s.categories.map((c) => CATEGORY_NAMES[c] || c).join('/'))
  if (mode === 'interval' && s.difficulty) parts.push(DIFF_NAMES[s.difficulty] || s.difficulty)
  if (mode === 'recognize') {
    if (s.type) parts.push(RECOGNIZE_TYPE_NAMES[s.type] || s.type)
    if (s.type === 'interval' && s.difficulty) parts.push(DIFF_NAMES[s.difficulty] || s.difficulty)
  }
  return parts.join(' · ')
}
function questionTitle(item) {
  const p = item.prompt || {}
  if (item.mode === 'staff') {
    if (p.type === 'note' && p.pitch) return pitchClassLabel(p.pitch) + ' 单音'
    if (p.type === 'chord' && p.notes) return p.notes.length + ' 音和弦'
  }
  if (item.mode === 'chord' && p.symbol) return p.symbol + (p.nameZh ? ' ' + p.nameZh : '')
  if (item.mode === 'scale' && p.name) return p.name
  if (item.mode === 'interval' && p.rootName) return p.rootName + ' ' + (p.direction === 'up' ? '上方' : '下方') + (p.intervalName || '')
  if (item.mode === 'recognize' && Array.isArray(p.notes)) {
    return p.notes.map(pitchClassLabel).join('·') + ' ' + (RECOGNIZE_TYPE_NAMES[p.sub] || p.sub || '')
  }
  return '题库题目'
}
function rootByName(name) {
  return CHORD_ROOTS.find((r) => r.name === name) || CHORD_ROOTS[0]
}

// 学生统计
async function loadStudents() {
  try {
    const data = await api.teacherGetStudents()
    students.value = data.students || []
  } catch (e) {
    ElMessage.error(e.message)
  }
}
async function openStudent(row) {
  try {
    const data = await api.teacherGetStudent(row.id)
    detailUser.value = data.user
    studentExercises.value = data.exercises || []
    studentDialog.value = true
  } catch (e) {
    ElMessage.error(e.message)
  }
}

// 练习布置
function onScopeChange() {
  if (scopeType.value === 'student' && !selectedStudentId.value) {
    assignItems.value = []
    return
  }
  loadAssignments()
}
async function loadAssignments() {
  try {
    if (scopeType.value === 'group') {
      const data = await api.teacherGetAssignments()
      assignItems.value = (data.group && data.group.items) || []
    } else {
      const data = await api.teacherGetAssignments(selectedStudentId.value)
      assignItems.value = (data.personal && data.personal.items) || []
    }
  } catch (e) {
    ElMessage.error(e.message)
  }
}
function addBankItem(q) {
  if (assignItems.value.some((i) => i.kind === 'bank' && i.bankQuestionId === q.id)) {
    ElMessage.warning('该题已在布置中')
    return
  }
  assignItems.value.push({ kind: 'bank', bankQuestionId: q.id, mode: q.mode, prompt: q.prompt })
}
function addPlanItem() {
  if (assignAddMode.value === 'chord' && planQualities.value.length === 0) {
    ElMessage.warning('请至少选择一种和弦品质')
    return
  }
  if (assignAddMode.value === 'scale' && planCategories.value.length === 0) {
    ElMessage.warning('请至少选择一种音阶类别')
    return
  }
  let settings
  if (assignAddMode.value === 'staff') settings = { count: planCount.value, difficulty: planDifficulty.value }
  else if (assignAddMode.value === 'chord') settings = { count: planCount.value, qualities: planQualities.value }
  else if (assignAddMode.value === 'scale') settings = { count: planCount.value, categories: planCategories.value }
  else if (assignAddMode.value === 'recognize') settings = { count: planCount.value, type: planType.value, ...(planType.value === 'interval' ? { difficulty: planDifficulty.value } : {}) }
  else settings = { count: planCount.value, difficulty: planDifficulty.value }
  assignItems.value.push({ kind: 'plan', mode: assignAddMode.value, settings })
}
function removeAssignItem(i) {
  assignItems.value.splice(i, 1)
}
async function saveAssignments() {
  const items = assignItems.value.map((i) =>
    i.kind === 'plan'
      ? { kind: 'plan', mode: i.mode, settings: i.settings }
      : { kind: 'bank', bankQuestionId: i.bankQuestionId }
  )
  const body = scopeType.value === 'group'
    ? { scope: 'group', items }
    : { scope: 'student', studentId: selectedStudentId.value, items }
  savingAssign.value = true
  try {
    await api.teacherPutAssignments(body)
    ElMessage.success('布置已保存')
    await loadAssignments()
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    savingAssign.value = false
  }
}

// 题库
async function loadBankQuestions() {
  try {
    const data = await api.teacherGetBankQuestions()
    bankQuestions.value = data.questions || []
  } catch (e) {
    ElMessage.error(e.message)
  }
}
function openBankDialog() {
  Object.assign(bankForm, {
    staffType: 'note',
    noteStep: 'C',
    noteAlter: 0,
    noteOctave: 4,
    chordNotes: [{ step: 'C', alter: 0, octave: 4 }],
    chordType: 'symbol',
    rootName: 'C',
    suffix: '',
    customSymbol: '',
    customNameZh: '',
    customPcs: [{ step: 'C', alter: 0 }],
    category: 'major',
    intervalName: '小二度',
    direction: 'up',
    recNotes: [],
  })
  bankMode.value = 'staff'
  bankDialog.value = true
}
function buildBankInput() {
  if (bankMode.value === 'staff') {
    if (bankForm.staffType === 'note') {
      return { type: 'note', pitch: { step: bankForm.noteStep, alter: bankForm.noteAlter, octave: bankForm.noteOctave } }
    }
    return { type: 'chord', notes: bankForm.chordNotes.map((n) => ({ step: n.step, alter: n.alter, octave: n.octave })) }
  }
  if (bankMode.value === 'chord') {
    if (bankForm.chordType === 'symbol') {
      const r = rootByName(bankForm.rootName)
      return { type: 'symbol', root: { step: r.step, alter: r.alter }, suffix: bankForm.suffix }
    }
    return {
      type: 'custom',
      symbol: bankForm.customSymbol,
      nameZh: bankForm.customNameZh,
      pitchClasses: bankForm.customPcs.map((p) => ({ step: p.step, alter: p.alter })),
    }
  }
  if (bankMode.value === 'scale') {
    return { rootName: bankForm.rootName, category: bankForm.category }
  }
  if (bankMode.value === 'recognize') {
    return {
      type: recognizeTypeFor(bankForm.recNotes),
      notes: bankForm.recNotes.map((n) => ({ step: n.step, alter: n.alter, octave: n.octave })),
    }
  }
  return { rootName: bankForm.rootName, intervalName: bankForm.intervalName, direction: bankForm.direction }
}
async function submitBankQuestion() {
  if (bankMode.value === 'recognize' && (!bankForm.recNotes || bankForm.recNotes.length < 2 || bankForm.recNotes.length > 4)) {
    ElMessage.warning('识别题需要 2–4 个音符')
    return
  }
  bankLoading.value = true
  try {
    await api.teacherCreateBankQuestion(bankMode.value, buildBankInput())
    ElMessage.success('题目已添加')
    bankDialog.value = false
    await loadBankQuestions()
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    bankLoading.value = false
  }
}
async function deleteBankQuestion(row) {
  try {
    await ElMessageBox.confirm('确定删除该题目吗？删除后不可恢复。', '删除题目', { type: 'warning' })
  } catch {
    return
  }
  try {
    await api.teacherDeleteBankQuestion(row.id)
    ElMessage.success('已删除')
    await loadBankQuestions()
  } catch (e) {
    ElMessage.error(e.message)
  }
}

// 邀请码
async function loadCodes() {
  try {
    const data = await api.teacherGetCodes()
    codes.value = data.codes || []
  } catch (e) {
    ElMessage.error(e.message)
  }
}
async function createCode() {
  loadingCodes.value = true
  try {
    const expiresAt = codeExpiresPicker.value ? Number(codeExpiresPicker.value) : null
    const data = await api.teacherCreateCode(codeMaxUses.value, expiresAt)
    lastQuota.value = data.inviteQuota
    ElMessage.success('学生邀请码已生成：' + data.code.code)
    codeExpiresPicker.value = null
    await loadCodes()
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    loadingCodes.value = false
  }
}
async function deleteCode(row) {
  try {
    await ElMessageBox.confirm('确定删除邀请码 ' + row.code + ' 吗？若未被使用将返还配额。', '删除邀请码', { type: 'warning' })
  } catch {
    return
  }
  try {
    const data = await api.teacherDeleteCode(row.id)
    lastQuota.value = data.inviteQuota
    ElMessage.success('已删除')
    await loadCodes()
  } catch (e) {
    ElMessage.error(e.message)
  }
}

async function onXmlPicked(evt) {
  const file = evt.target.files && evt.target.files[0]
  evt.target.value = ''
  if (!file) return
  let text
  try {
    text = await file.text()
  } catch (err) {
    ElMessage.error('读取文件失败')
    return
  }
  try {
    const data = await api.parseBankQuestionsXml(text)
    xmlCandidates.value = (data.candidates || []).map((c) => ({ ...c, checked: !!c.ok }))
    xmlSkipped.value = Array.isArray(data.skipped) ? data.skipped.length : (data.skipped || 0)
    xmlDialog.value = true
  } catch (e) {
    ElMessage.error(e.message)
  }
}
async function importXmlCandidates() {
  const picked = xmlCandidates.value.filter((c) => c.ok && c.checked)
  if (!picked.length) {
    ElMessage.warning('请先勾选要导入的候选')
    return
  }
  xmlImporting.value = true
  let okCount = 0
  let failCount = 0
  let firstError = ''
  for (const c of picked) {
    try {
      await api.teacherCreateBankQuestion('recognize', { type: c.type, notes: c.notes })
      okCount += 1
    } catch (e) {
      failCount += 1
      if (!firstError) firstError = e.message
    }
  }
  xmlImporting.value = false
  const msg = '已导入 ' + okCount + ' 题' + (failCount ? '，失败 ' + failCount + ' 题' + (firstError ? '（' + firstError + '）' : '') : '')
  if (failCount) ElMessage.warning(msg)
  else ElMessage.success(msg)
  xmlDialog.value = false
  await loadBankQuestions()
}

// 错题集
function asObj(v) {
  if (v && typeof v === 'string') {
    try { return JSON.parse(v) } catch { return null }
  }
  return v || null
}
function studentName(row) {
  if (row.username) return row.username
  if (row.student && row.student.username) return row.student.username
  if (row.studentUsername) return row.studentUsername
  return '—'
}
function noteListText(notes, withOctave) {
  if (!Array.isArray(notes)) return ''
  const label = withOctave ? pitchName : pitchClassLabel
  return notes.map((n) => (n && n.step != null ? label(n) : '')).filter(Boolean).join(' · ')
}
function wrongAnswerText(row) {
  const wrong = asObj(row.wrongNotes)
  if (!wrong) return ''
  if (row.mode === 'recognize') {
    if (typeof wrong === 'object') return wrong.intervalName || wrong.symbol || ''
    return String(wrong)
  }
  return noteListText(wrong, row.mode === 'staff')
}
function rightAnswerText(row) {
  const a = asObj(row.answer)
  if (!a) return ''
  if (row.mode === 'recognize') {
    if (a.kind === 'interval') return a.intervalName || ''
    return a.symbol ? a.symbol + (a.nameZh ? ' ' + a.nameZh : '') : (a.intervalName || '')
  }
  if (row.mode === 'chord') {
    const pcs = a.pitchClasses || []
    const base = pcs.map((p) => pitchClassLabel(p)).join(' · ')
    const desc = chordIntervalText(pcs)
    return base + (desc ? '（' + desc + '）' : '')
  }
  return noteListText(a.notes || a.pitchClasses || [], row.mode === 'staff')
}
async function loadWrongAnswers() {
  try {
    const data = await api.teacherGetWrongAnswers({ studentId: wbStudentId.value || undefined, mode: wbMode.value || undefined })
    wrongAnswers.value = data.items || []
  } catch (e) {
    ElMessage.error(e.message)
  }
}
async function deleteWrongAnswer(row) {
  try {
    await ElMessageBox.confirm('确定删除该错题记录吗？删除后不可恢复。', '删除错题', { type: 'warning' })
  } catch {
    return
  }
  try {
    await api.teacherDeleteWrongAnswer(row.id)
    ElMessage.success('已删除')
    await loadWrongAnswers()
  } catch (e) {
    ElMessage.error(e.message)
  }
}

onMounted(() => {
  if (state.user?.role !== 'teacher') return
  loadStudents()
  loadBankQuestions()
  loadCodes()
  loadAssignments()
  loadWrongAnswers()
})
</script>

<style scoped>
.row-between { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
.assign-items { margin-bottom: 8px; }
.assign-row { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
.bank-pick-list { max-height: 240px; overflow-y: auto; border: 1px solid #ebeef5; border-radius: 4px; padding: 8px; }
.bank-pick-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 4px 0; }
.check-block { margin: 4px 0 8px; }
.pitch-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
</style>
