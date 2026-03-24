import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Trophy, Plus, Trash2, Lock, Unlock, Settings, Users, RefreshCw, Save, Crown, ShieldCheck, AlertCircle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { createClient } from "@supabase/supabase-js";

// =============================
// 설정
// =============================
// 배포할 때 아래 값만 넣으면 여러 사람이 동시에 보는 실시간 모드가 켜집니다.
// 지금 비어 있으면 로컬 데모 모드(localStorage)로 동작합니다.
const SUPABASE_URL = "";
const SUPABASE_ANON_KEY = "";
const SUPABASE_TABLE = "leaderboard_state";
const ADMIN_PASSWORD = "leaderboard-admin-1234";

// 단일 row 방식으로 전체 상태를 저장합니다.
const STATE_ROW_ID = "main";

const ACTIVITY_TYPES = [
  {
    id: "group_meal",
    name: "다 같이 외식",
    scoreMode: "fixed",
    fixedScore: 500,
    description: "고정 500점",
  },
  {
    id: "group_drink",
    name: "다 같이 술",
    scoreMode: "drink",
    fixedScore: 0,
    description: "소주 1병 당 200점, 최대 1600점(8병). 맥주 2병 = 소주 1병",
  },
  {
    id: "joint_group",
    name: "합동 친목조",
    scoreMode: "joint",
    fixedScore: 0,
    description: "활동점수 + 200점",
  },
  {
    id: "photo",
    name: "인생네컷 찍기",
    scoreMode: "fixed",
    fixedScore: 200,
    description: "디딤돌 계정 태그해서 인스타 업로드 + 동방 붙이기 필수",
  },
  {
    id: "outside_activity",
    name: "학교 밖 활동",
    scoreMode: "fixed",
    fixedScore: 400,
    description: "노래방, PC방, 당구장, 볼링장, 영화 등 / 1시간 이상",
  },
  {
    id: "study_together",
    name: "학교에서 공부 같이하기",
    scoreMode: "fixed",
    fixedScore: 400,
    description: "1시간 이상, 타임랩스 영상 인증 필요",
  },
  {
    id: "cafe",
    name: "카페가기",
    scoreMode: "fixed",
    fixedScore: 200,
    description: "1시간 이상",
  },
  {
    id: "delivery_meal",
    name: "배달해서 다 같이 먹기",
    scoreMode: "fixed",
    fixedScore: 400,
    description: "고정 400점",
  },
  {
    id: "school_meal",
    name: "학식 먹기",
    scoreMode: "fixed",
    fixedScore: 300,
    description: "고정 300점",
  },
  {
    id: "daejeon_trip",
    name: "대전 내 여행",
    scoreMode: "fixed",
    fixedScore: 2500,
    description: "부회장이 개추 박아야 됨",
  },
  {
    id: "outside_daejeon_trip",
    name: "대전 외 여행",
    scoreMode: "fixed",
    fixedScore: 5000,
    description: "부회장이 개추 박아야 됨",
  },
  {
    id: "drink_battle_win",
    name: "친목조끼리 술배틀 승리",
    scoreMode: "fixed",
    fixedScore: 1000,
    description: "이긴 팀이 1000점 강탈 / 2번과 동시 인정 X",
  },
  {
    id: "custom",
    name: "직접 입력",
    scoreMode: "manual",
    fixedScore: 0,
    description: "임의 점수 입력",
  },
];

function createEmptyTeam(name = "") {
  return {
    id: crypto.randomUUID(),
    leaderName: name,
    members: [],
    createdAt: new Date().toISOString(),
  };
}

function createDefaultState() {
  return {
    title: "친목조 리더보드",
    subtitle: "실시간 점수판",
    teams: [createEmptyTeam("1조 조장"), createEmptyTeam("2조 조장"), createEmptyTeam("3조 조장")],
    entries: [],
    updatedAt: new Date().toISOString(),
  };
}

function getActivityMeta(activityId) {
  return ACTIVITY_TYPES.find((a) => a.id === activityId) || ACTIVITY_TYPES[0];
}

function calculateEntryScore(entry) {
  const meta = getActivityMeta(entry.activityId);

  if (meta.scoreMode === "fixed") return meta.fixedScore;

  if (meta.scoreMode === "drink") {
    const sojuBottles = Number(entry.sojuBottles || 0);
    const beerBottles = Number(entry.beerBottles || 0);
    const equivalentSoju = sojuBottles + beerBottles / 2;
    return Math.min(Math.floor(equivalentSoju * 200), 1600);
  }

  if (meta.scoreMode === "joint") {
    return Math.max(0, Number(entry.baseScore || 0)) + 200;
  }

  if (meta.scoreMode === "manual") {
    return Math.max(0, Number(entry.manualScore || 0));
  }

  return 0;
}

function formatDateTime(iso) {
  try {
    return new Date(iso).toLocaleString("ko-KR");
  } catch {
    return iso;
  }
}

function useSupabaseSync(enabled, state, setState) {
  const clientRef = useRef(null);
  const savingRef = useRef(false);
  const initializedRef = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return;

    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    clientRef.current = supabase;

    let channel;

    const init = async () => {
      const { data } = await supabase
        .from(SUPABASE_TABLE)
        .select("id, payload")
        .eq("id", STATE_ROW_ID)
        .single();

      if (data?.payload) {
        setState(data.payload);
      } else {
        await supabase.from(SUPABASE_TABLE).upsert({
          id: STATE_ROW_ID,
          payload: state,
          updated_at: new Date().toISOString(),
        });
      }

      initializedRef.current = true;

      channel = supabase
        .channel("leaderboard-live")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: SUPABASE_TABLE, filter: `id=eq.${STATE_ROW_ID}` },
          (payload) => {
            const next = payload.new?.payload;
            if (next) setState(next);
          }
        )
        .subscribe();
    };

    init();

    return () => {
      if (channel) supabase.removeChannel(channel);
    };
  }, [enabled, setState, state]);

  const saveRemote = async (nextState) => {
    if (!enabled) return;
    if (!clientRef.current) return;
    if (!initializedRef.current) return;

    savingRef.current = true;
    try {
      await clientRef.current.from(SUPABASE_TABLE).upsert({
        id: STATE_ROW_ID,
        payload: nextState,
        updated_at: new Date().toISOString(),
      });
    } finally {
      savingRef.current = false;
    }
  };

  return { saveRemote };
}

function StatCard({ label, value, icon: Icon }) {
  return (
    <Card className="rounded-2xl shadow-sm">
      <CardContent className="p-4 flex items-center justify-between">
        <div>
          <div className="text-sm text-muted-foreground">{label}</div>
          <div className="text-2xl font-bold mt-1">{value}</div>
        </div>
        <div className="p-3 rounded-2xl bg-muted">
          <Icon className="w-5 h-5" />
        </div>
      </CardContent>
    </Card>
  );
}

function TeamScoreCard({ rank, team, score, activityCount }) {
  const medals = ["🥇", "🥈", "🥉"];
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <Card className="rounded-3xl shadow-sm overflow-hidden">
        <CardContent className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-muted flex items-center justify-center text-lg font-bold">
                {medals[rank - 1] || rank}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <div className="font-bold text-lg">{team.leaderName || "이름 없는 조"}</div>
                  {rank === 1 && <Badge className="rounded-full">1등</Badge>}
                </div>
                <div className="text-sm text-muted-foreground">구성원 {team.members.length}명</div>
              </div>
            </div>
            <div className="text-right">
              <div className="text-3xl font-black">{score.toLocaleString()}</div>
              <div className="text-sm text-muted-foreground">총점</div>
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between text-sm text-muted-foreground">
            <span>활동 기록 {activityCount}개</span>
            <span>조장: {team.leaderName || "미지정"}</span>
          </div>
        </CardContent>
      </Card>
    </motion.div>
  );
}

function EntryForm({ teams, onSubmit, defaultTeamId }) {
  const [teamId, setTeamId] = useState(defaultTeamId || teams[0]?.id || "");
  const [activityId, setActivityId] = useState("group_meal");
  const [note, setNote] = useState("");
  const [sojuBottles, setSojuBottles] = useState(0);
  const [beerBottles, setBeerBottles] = useState(0);
  const [baseScore, setBaseScore] = useState(0);
  const [manualScore, setManualScore] = useState(0);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 16));

  useEffect(() => {
    if (!teamId && teams[0]?.id) setTeamId(teams[0].id);
  }, [teamId, teams]);

  const meta = getActivityMeta(activityId);
  const previewScore = calculateEntryScore({ activityId, sojuBottles, beerBottles, baseScore, manualScore });

  const submit = () => {
    if (!teamId) return;
    onSubmit({
      id: crypto.randomUUID(),
      teamId,
      activityId,
      note,
      sojuBottles: Number(sojuBottles || 0),
      beerBottles: Number(beerBottles || 0),
      baseScore: Number(baseScore || 0),
      manualScore: Number(manualScore || 0),
      score: previewScore,
      occurredAt: new Date(date).toISOString(),
      createdAt: new Date().toISOString(),
    });

    setNote("");
    setSojuBottles(0);
    setBeerBottles(0);
    setBaseScore(0);
    setManualScore(0);
  };

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>조 선택</Label>
          <Select value={teamId} onValueChange={setTeamId}>
            <SelectTrigger className="rounded-2xl">
              <SelectValue placeholder="조 선택" />
            </SelectTrigger>
            <SelectContent>
              {teams.map((team) => (
                <SelectItem key={team.id} value={team.id}>
                  {team.leaderName || "이름 없는 조"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label>활동 항목</Label>
          <Select value={activityId} onValueChange={setActivityId}>
            <SelectTrigger className="rounded-2xl">
              <SelectValue placeholder="활동 선택" />
            </SelectTrigger>
            <SelectContent>
              {ACTIVITY_TYPES.map((activity) => (
                <SelectItem key={activity.id} value={activity.id}>
                  {activity.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-2">
        <Label>설명</Label>
        <div className="text-sm text-muted-foreground rounded-2xl bg-muted p-3">{meta.description}</div>
      </div>

      {meta.scoreMode === "drink" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label>소주 병 수</Label>
            <Input type="number" value={sojuBottles} onChange={(e) => setSojuBottles(e.target.value)} className="rounded-2xl" />
          </div>
          <div className="space-y-2">
            <Label>맥주 병 수</Label>
            <Input type="number" value={beerBottles} onChange={(e) => setBeerBottles(e.target.value)} className="rounded-2xl" />
          </div>
        </div>
      )}

      {meta.scoreMode === "joint" && (
        <div className="space-y-2">
          <Label>기준 활동 점수</Label>
          <Input type="number" value={baseScore} onChange={(e) => setBaseScore(e.target.value)} className="rounded-2xl" />
        </div>
      )}

      {meta.scoreMode === "manual" && (
        <div className="space-y-2">
          <Label>직접 입력 점수</Label>
          <Input type="number" value={manualScore} onChange={(e) => setManualScore(e.target.value)} className="rounded-2xl" />
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>활동 시각</Label>
          <Input type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} className="rounded-2xl" />
        </div>
        <div className="space-y-2">
          <Label>메모 / 인증 비고</Label>
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="예: 타임랩스 업로드 완료" className="rounded-2xl" />
        </div>
      </div>

      <div className="rounded-2xl border p-4 flex items-center justify-between">
        <div>
          <div className="text-sm text-muted-foreground">자동 계산 점수</div>
          <div className="text-2xl font-black">{previewScore.toLocaleString()}점</div>
        </div>
        <Button className="rounded-2xl" onClick={submit}>기록 추가</Button>
      </div>
    </div>
  );
}

export default function ChinmokjoLeaderboardApp() {
  const [state, setState] = useState(() => {
    const saved = localStorage.getItem("chinmokjo-leaderboard-state");
    return saved ? JSON.parse(saved) : createDefaultState();
  });
  const [adminInput, setAdminInput] = useState("");
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const [newLeaderName, setNewLeaderName] = useState("");
  const [newMemberName, setNewMemberName] = useState("");
  const [selectedTeamId, setSelectedTeamId] = useState("");
  const [realtimeEnabled, setRealtimeEnabled] = useState(Boolean(SUPABASE_URL && SUPABASE_ANON_KEY));

  const { saveRemote } = useSupabaseSync(realtimeEnabled, state, setState);

  useEffect(() => {
    localStorage.setItem("chinmokjo-leaderboard-state", JSON.stringify(state));
  }, [state]);

  useEffect(() => {
    if (!selectedTeamId && state.teams[0]?.id) {
      setSelectedTeamId(state.teams[0].id);
    }
  }, [selectedTeamId, state.teams]);

  const commit = (updater) => {
    setState((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      const finalState = {
        ...next,
        updatedAt: new Date().toISOString(),
      };
      saveRemote(finalState);
      return finalState;
    });
  };

  const rankedTeams = useMemo(() => {
    const totals = state.teams.map((team) => {
      const entries = state.entries.filter((entry) => entry.teamId === team.id);
      const score = entries.reduce((sum, entry) => sum + Number(entry.score || 0), 0);
      return { team, score, activityCount: entries.length };
    });
    return totals.sort((a, b) => b.score - a.score);
  }, [state.entries, state.teams]);

  const totalActivities = state.entries.length;
  const totalScore = rankedTeams.reduce((sum, item) => sum + item.score, 0);

  const unlockAdmin = () => {
    if (adminInput === ADMIN_PASSWORD) {
      setAdminUnlocked(true);
      setAdminInput("");
    }
  };

  const addTeam = () => {
    if (!newLeaderName.trim()) return;
    commit((prev) => ({
      ...prev,
      teams: [...prev.teams, createEmptyTeam(newLeaderName.trim())],
    }));
    setNewLeaderName("");
  };

  const removeTeam = (teamId) => {
    commit((prev) => ({
      ...prev,
      teams: prev.teams.filter((team) => team.id !== teamId),
      entries: prev.entries.filter((entry) => entry.teamId !== teamId),
    }));
  };

  const renameTeam = (teamId, leaderName) => {
    commit((prev) => ({
      ...prev,
      teams: prev.teams.map((team) => (team.id === teamId ? { ...team, leaderName } : team)),
    }));
  };

  const addMember = () => {
    if (!selectedTeamId || !newMemberName.trim()) return;
    commit((prev) => ({
      ...prev,
      teams: prev.teams.map((team) =>
        team.id === selectedTeamId
          ? { ...team, members: [...team.members, { id: crypto.randomUUID(), name: newMemberName.trim() }] }
          : team
      ),
    }));
    setNewMemberName("");
  };

  const removeMember = (teamId, memberId) => {
    commit((prev) => ({
      ...prev,
      teams: prev.teams.map((team) =>
        team.id === teamId
          ? { ...team, members: team.members.filter((member) => member.id !== memberId) }
          : team
      ),
    }));
  };

  const addEntry = (entry) => {
    const activity = getActivityMeta(entry.activityId);

    if (entry.activityId === "group_drink") {
      const sameMomentBattle = state.entries.some(
        (e) => e.teamId === entry.teamId && e.activityId === "drink_battle_win" && e.occurredAt === entry.occurredAt
      );
      if (sameMomentBattle) {
        alert("술배틀 승리와 다 같이 술은 같은 시각에 동시 인정되지 않게 해두었습니다.");
        return;
      }
    }

    if (entry.activityId === "drink_battle_win") {
      const sameMomentDrink = state.entries.some(
        (e) => e.teamId === entry.teamId && e.activityId === "group_drink" && e.occurredAt === entry.occurredAt
      );
      if (sameMomentDrink) {
        alert("술배틀 승리와 다 같이 술은 같은 시각에 동시 인정되지 않게 해두었습니다.");
        return;
      }
    }

    commit((prev) => ({
      ...prev,
      entries: [
        {
          ...entry,
          activityName: activity.name,
          score: calculateEntryScore(entry),
        },
        ...prev.entries,
      ],
    }));
  };

  const deleteEntry = (entryId) => {
    commit((prev) => ({
      ...prev,
      entries: prev.entries.filter((entry) => entry.id !== entryId),
    }));
  };

  const resetAll = () => {
    commit(createDefaultState());
  };

  const selectedTeam = state.teams.find((team) => team.id === selectedTeamId);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-7xl mx-auto p-4 md:p-8">
        <div className="grid grid-cols-1 xl:grid-cols-[1.5fr_0.85fr] gap-6">
          <div className="space-y-6">
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
              <Card className="rounded-3xl shadow-sm overflow-hidden">
                <CardContent className="p-6 md:p-8">
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-3xl bg-muted flex items-center justify-center">
                          <Trophy className="w-6 h-6" />
                        </div>
                        <div>
                          <div className="text-3xl md:text-4xl font-black tracking-tight">{state.title}</div>
                          <div className="text-muted-foreground mt-1">{state.subtitle}</div>
                        </div>
                      </div>
                      <div className="text-xs text-muted-foreground mt-4">
                        마지막 업데이트: {formatDateTime(state.updatedAt)}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant="secondary" className="rounded-full px-3 py-1">
                        {realtimeEnabled ? "실시간 동기화 ON" : "데모 모드"}
                      </Badge>
                      <Dialog>
                        <DialogTrigger asChild>
                          <Button variant="outline" className="rounded-2xl">점수 규칙 보기</Button>
                        </DialogTrigger>
                        <DialogContent className="max-w-3xl rounded-3xl">
                          <DialogHeader>
                            <DialogTitle>점수 규칙</DialogTitle>
                          </DialogHeader>
                          <ScrollArea className="max-h-[70vh] pr-4">
                            <div className="grid gap-3">
                              {ACTIVITY_TYPES.filter((x) => x.id !== "custom").map((activity, index) => (
                                <div key={activity.id} className="rounded-2xl border p-4">
                                  <div className="font-semibold">{index + 1}. {activity.name}</div>
                                  <div className="text-sm text-muted-foreground mt-1">{activity.description}</div>
                                </div>
                              ))}
                            </div>
                          </ScrollArea>
                        </DialogContent>
                      </Dialog>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </motion.div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <StatCard label="전체 조 수" value={state.teams.length} icon={Users} />
              <StatCard label="전체 활동 수" value={totalActivities} icon={Crown} />
              <StatCard label="누적 총점" value={totalScore.toLocaleString()} icon={Trophy} />
            </div>

            <Card className="rounded-3xl shadow-sm">
              <CardHeader>
                <CardTitle>현재 순위</CardTitle>
                <CardDescription>점수 높은 순으로 자동 정렬됩니다.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4">
                {rankedTeams.map((item, idx) => (
                  <TeamScoreCard
                    key={item.team.id}
                    rank={idx + 1}
                    team={item.team}
                    score={item.score}
                    activityCount={item.activityCount}
                  />
                ))}
              </CardContent>
            </Card>

            <Card className="rounded-3xl shadow-sm">
              <CardHeader>
                <CardTitle>최근 활동</CardTitle>
                <CardDescription>어드민 패널에서 추가하면 여기 즉시 반영됩니다.</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid gap-3">
                  {state.entries.length === 0 && (
                    <div className="text-sm text-muted-foreground rounded-2xl bg-muted p-4">아직 기록된 활동이 없습니다.</div>
                  )}
                  {state.entries.slice(0, 20).map((entry) => {
                    const team = state.teams.find((t) => t.id === entry.teamId);
                    return (
                      <div key={entry.id} className="rounded-2xl border p-4 flex items-start justify-between gap-4">
                        <div>
                          <div className="font-semibold">{team?.leaderName || "삭제된 조"} · {entry.activityName}</div>
                          <div className="text-sm text-muted-foreground mt-1">{formatDateTime(entry.occurredAt)}</div>
                          {entry.note ? <div className="text-sm mt-2">{entry.note}</div> : null}
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-xl font-black">+{Number(entry.score).toLocaleString()}</div>
                          <div className="text-xs text-muted-foreground">점수</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          </div>

          <div>
            <Card className="rounded-3xl shadow-sm sticky top-4">
              <CardHeader>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <CardTitle className="flex items-center gap-2"><Settings className="w-5 h-5" /> 어드민 패널</CardTitle>
                    <CardDescription>팀 추가/수정/삭제, 활동 입력, 점수 자동 계산</CardDescription>
                  </div>
                  {adminUnlocked ? <Unlock className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
                </div>
              </CardHeader>
              <CardContent>
                {!adminUnlocked ? (
                  <div className="space-y-4">
                    <div className="rounded-2xl bg-muted p-4 text-sm text-muted-foreground">
                      비밀번호로 어드민 잠금을 해제하면 팀 관리와 점수 수정이 가능합니다.
                    </div>
                    <div className="space-y-2">
                      <Label>어드민 비밀번호</Label>
                      <Input
                        type="password"
                        value={adminInput}
                        onChange={(e) => setAdminInput(e.target.value)}
                        placeholder="비밀번호 입력"
                        className="rounded-2xl"
                      />
                    </div>
                    <Button onClick={unlockAdmin} className="w-full rounded-2xl">잠금 해제</Button>
                    <div className="text-xs text-muted-foreground">
                      배포할 때는 비밀번호를 클라이언트 코드에 두지 말고 서버 인증으로 바꾸는 걸 추천합니다.
                    </div>
                  </div>
                ) : (
                  <Tabs defaultValue="teams" className="w-full">
                    <TabsList className="grid grid-cols-3 rounded-2xl w-full">
                      <TabsTrigger value="teams">팀 관리</TabsTrigger>
                      <TabsTrigger value="entries">점수 입력</TabsTrigger>
                      <TabsTrigger value="system">시스템</TabsTrigger>
                    </TabsList>

                    <TabsContent value="teams" className="mt-4 space-y-4">
                      <Card className="rounded-2xl border-dashed">
                        <CardContent className="p-4 space-y-3">
                          <div className="font-semibold">조 추가</div>
                          <Input
                            value={newLeaderName}
                            onChange={(e) => setNewLeaderName(e.target.value)}
                            placeholder="예: 김민수 조장"
                            className="rounded-2xl"
                          />
                          <Button onClick={addTeam} className="w-full rounded-2xl"><Plus className="w-4 h-4 mr-1" /> 조 만들기</Button>
                        </CardContent>
                      </Card>

                      <div className="space-y-3">
                        {state.teams.map((team) => (
                          <Card key={team.id} className="rounded-2xl">
                            <CardContent className="p-4 space-y-4">
                              <div className="flex items-center justify-between gap-3">
                                <div className="font-semibold">조 정보</div>
                                <Button variant="destructive" size="sm" className="rounded-xl" onClick={() => removeTeam(team.id)}>
                                  <Trash2 className="w-4 h-4 mr-1" /> 삭제
                                </Button>
                              </div>

                              <div className="space-y-2">
                                <Label>조장 이름</Label>
                                <Input
                                  value={team.leaderName}
                                  onChange={(e) => renameTeam(team.id, e.target.value)}
                                  className="rounded-2xl"
                                />
                              </div>

                              <Separator />

                              <div className="space-y-2">
                                <Label>조원 추가</Label>
                                <div className="flex gap-2">
                                  <Input
                                    value={selectedTeamId === team.id ? newMemberName : ""}
                                    onChange={(e) => {
                                      setSelectedTeamId(team.id);
                                      setNewMemberName(e.target.value);
                                    }}
                                    placeholder="조원 이름"
                                    className="rounded-2xl"
                                  />
                                  <Button
                                    className="rounded-2xl"
                                    onClick={() => {
                                      setSelectedTeamId(team.id);
                                      setTimeout(addMember, 0);
                                    }}
                                  >추가</Button>
                                </div>
                              </div>

                              <div className="flex flex-wrap gap-2">
                                {team.members.length === 0 && <div className="text-sm text-muted-foreground">조원이 아직 없습니다.</div>}
                                {team.members.map((member) => (
                                  <Badge key={member.id} variant="secondary" className="rounded-full pl-3 pr-2 py-1 gap-2">
                                    {member.name}
                                    <button onClick={() => removeMember(team.id, member.id)}>
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  </Badge>
                                ))}
                              </div>
                            </CardContent>
                          </Card>
                        ))}
                      </div>
                    </TabsContent>

                    <TabsContent value="entries" className="mt-4 space-y-4">
                      <EntryForm teams={state.teams} onSubmit={addEntry} defaultTeamId={selectedTeamId} />

                      <Separator />

                      <div className="space-y-3">
                        <div className="font-semibold">전체 활동 기록 관리</div>
                        {state.entries.length === 0 && (
                          <div className="text-sm text-muted-foreground rounded-2xl bg-muted p-4">삭제할 기록이 없습니다.</div>
                        )}
                        {state.entries.map((entry) => {
                          const team = state.teams.find((t) => t.id === entry.teamId);
                          return (
                            <div key={entry.id} className="rounded-2xl border p-3 flex items-center justify-between gap-3">
                              <div>
                                <div className="font-medium">{team?.leaderName || "삭제된 조"} · {entry.activityName}</div>
                                <div className="text-xs text-muted-foreground">{formatDateTime(entry.occurredAt)} · {Number(entry.score).toLocaleString()}점</div>
                              </div>
                              <Button variant="ghost" size="icon" className="rounded-xl" onClick={() => deleteEntry(entry.id)}>
                                <Trash2 className="w-4 h-4" />
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    </TabsContent>

                    <TabsContent value="system" className="mt-4 space-y-4">
                      <div className="rounded-2xl border p-4 space-y-4">
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="font-semibold">실시간 동기화</div>
                            <div className="text-sm text-muted-foreground">Supabase 설정값이 들어가 있으면 켤 수 있습니다.</div>
                          </div>
                          <Switch checked={realtimeEnabled} onCheckedChange={setRealtimeEnabled} />
                        </div>
                        {!SUPABASE_URL || !SUPABASE_ANON_KEY ? (
                          <div className="rounded-2xl bg-amber-50 text-amber-900 p-3 text-sm flex gap-2">
                            <AlertCircle className="w-4 h-4 mt-0.5" />
                            현재는 데모 모드입니다. 여러 사람이 즉시 같이 보려면 Supabase URL / anon key를 넣어 주세요.
                          </div>
                        ) : (
                          <div className="rounded-2xl bg-emerald-50 text-emerald-900 p-3 text-sm flex gap-2">
                            <ShieldCheck className="w-4 h-4 mt-0.5" />
                            실시간 동기화가 활성화되어 있습니다.
                          </div>
                        )}
                        <Button variant="outline" className="w-full rounded-2xl" onClick={() => saveRemote(state)}>
                          <Save className="w-4 h-4 mr-1" /> 지금 상태 강제 저장
                        </Button>
                      </div>

                      <div className="rounded-2xl border p-4 space-y-3">
                        <div className="font-semibold">제목 수정</div>
                        <Input
                          value={state.title}
                          onChange={(e) => commit((prev) => ({ ...prev, title: e.target.value }))}
                          className="rounded-2xl"
                        />
                        <Input
                          value={state.subtitle}
                          onChange={(e) => commit((prev) => ({ ...prev, subtitle: e.target.value }))}
                          className="rounded-2xl"
                        />
                      </div>

                      <div className="rounded-2xl border p-4 space-y-3">
                        <div className="font-semibold">데이터 초기화</div>
                        <div className="text-sm text-muted-foreground">모든 팀과 활동 기록이 지워집니다.</div>
                        <Button variant="destructive" className="w-full rounded-2xl" onClick={resetAll}>
                          <RefreshCw className="w-4 h-4 mr-1" /> 전체 초기화
                        </Button>
                      </div>
                    </TabsContent>
                  </Tabs>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
