import React from 'react';
import { useActivityRanking } from '@/hooks/useActivityRanking';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Loader2, Trophy, Clock } from 'lucide-react';

const ActivityRankingCard: React.FC = () => {
  const {ranking,loading,error} = useActivityRanking('week');

  const formatDuration = (seconds: number) => {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;

    if (hours > 0) {
      return `${hours}h ${minutes}m ${secs}s`;
    }
    if (minutes > 0) {
      return `${minutes}m ${secs}s`;
    }
    return `${secs}s`;
  };

  const getMedalStyle = (position: number) => {
    switch (position) {
      case 0:
        return {
          bg: 'bg-gradient-to-r from-yellow-400/20 via-yellow-300/20 to-yellow-500/20',
          border: 'border-yellow-400/50',
          medal: '🏆',
          shimmer: true,
        };
      case 1:
        return {
          bg: 'bg-gradient-to-r from-slate-300/20 via-slate-200/20 to-slate-400/20',
          border: 'border-slate-400/50',
          medal: '🥈',
          shimmer: false,
        };
      case 2:
        return {
          bg: 'bg-gradient-to-r from-amber-600/20 via-amber-500/20 to-amber-700/20',
          border: 'border-amber-600/50',
          medal: '🥉',
          shimmer: false,
        };
      default:
        return {
          bg: 'bg-muted/50',
          border: 'border-transparent',
          medal: '',
          shimmer: false,
        };
    }
  };

  if (loading) {
    return (
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Trophy className="w-5 h-5 text-yellow-500" />
            Top 3 Mais Ativos da Semana
          </CardTitle>
        </CardHeader>
        <CardContent className="flex justify-center py-8">
          <Loader2 className="w-6 h-6 animate-spin text-primary" />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Trophy className="w-5 h-5 text-yellow-500" />
          Top 3 Mais Ativos da Semana
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">Tempo de sessão registrado no Portal · horário de Brasília</p>
        {error && <p role="status" className="text-xs text-muted-foreground">Não foi possível atualizar o ranking agora.</p>}
        {ranking.length === 0 && !error ? (
          <p className="text-sm text-muted-foreground text-center py-4">
            Nenhuma atividade registrada nesta semana
          </p>
        ) : (
          ranking.map((user, index) => {
            const style = getMedalStyle(index);
            return (
              <div
                key={user.user_id}
                className={`relative flex items-center gap-3 p-3 rounded-lg border ${style.bg} ${style.border} transition-all ${
                  style.shimmer ? 'animate-pulse' : ''
                }`}
              >
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <span className="text-xl">{style.medal}</span>
                  <Avatar className="w-9 h-9 border-2 border-background">
                    <AvatarImage src={user.avatar_url || undefined} />
                    <AvatarFallback className="text-xs font-semibold">
                      {user.full_name?.charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm truncate">
                      {user.full_name}
                    </p>
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Clock className="w-3 h-3" />
                      <span className="font-mono">{formatDuration(user.total_duration)}</span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </CardContent>
    </Card>
  );
};

export default ActivityRankingCard;
