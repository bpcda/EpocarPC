import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { ChevronLeft, ChevronRight, Search, Loader2, UserX } from "lucide-react";
import DeleteAccountDialog from "@/components/DeleteAccountDialog";
import { ADMIN_DELETE_PHRASE, adminDeleteAccount } from "@/lib/account-deletion";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { CATEGORY_ROLES, BOARD_ROLES } from "@/lib/association";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type Role = "admin" | "staff" | "user" | keyof typeof CATEGORY_ROLES | keyof typeof BOARD_ROLES;
const SYSTEM_ROLES: [Role, string][] = [["admin","admin"],["staff","staff"]];

interface UserRow {
  user_id: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  created_at: string;
  roles: Role[];
  total_count: number;
}

const PAGE_SIZE = 20;

export default function UsersTab() {
  const { user: currentUser } = useAuth();
  const [rows, setRows] = useState<UserRow[]>([]);
  const [error,setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [updating, setUpdating] = useState<string | null>(null);
  const [pending, setPending] = useState<{
    userId: string;
    role: Role;
    grant: boolean;
    label: string;
  } | null>(null);

  const [deleting, setDeleting] = useState<{ userId: string; label: string } | null>(null);

  const totalPages = useMemo(() => Math.max(1, Math.ceil(total / PAGE_SIZE)), [total]);

  // Debounce search input
  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const fetchUsers = async () => {
    setLoading(true);setError("");
    try {
    const { data, error } = await supabase.rpc("admin_list_users", {
      _search: debounced,
      _limit: PAGE_SIZE,
      _offset: (page - 1) * PAGE_SIZE,
    });
    if (error) {
      throw new Error("unavailable");
    } else {
      const list = (data ?? []) as UserRow[];
      setRows(list);
      setTotal(list[0]?.total_count ?? 0);
    }
    } catch {setError("Elenco non aggiornato. Verifica la connessione e riprova.");}
    finally {setLoading(false);}
  };

  useEffect(() => {
    fetchUsers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced, page]);

  const confirmToggle = async () => {
    if (!pending) return;
    const { userId, role, grant } = pending;
    setPending(null);
    setUpdating(`${userId}:${role}`);
    const { error } = await supabase.rpc("admin_set_user_role", {
      _user_id: userId,
      _role: role as "admin",
      _grant: grant,
    });
    setUpdating(null);
    if (error) {
      toast({ title: "Errore", description: error.message, variant: "destructive" });
      return;
    }
    toast({
      title: grant ? "Ruolo assegnato" : "Ruolo rimosso",
      description: `${role} → ${grant ? "concesso" : "revocato"}`,
    });
    fetchUsers();
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-6 gap-4 flex-wrap">

        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            aria-label="Cerca utenti per nome o email" placeholder="Cerca per nome o email…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
      </div>

      {error && <div role="alert" className="mb-4 border border-destructive/40 p-3"><p>{error}</p><Button variant="outline" onClick={fetchUsers}>Riprova</Button></div>}
      <div className="border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nome</TableHead>
              <TableHead>Email</TableHead>
              <TableHead className="hidden md:table-cell">Registrato</TableHead>
              <TableHead className="min-w-[22rem]">Ruoli</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={4} className="text-center py-12">
                  <Loader2 className="h-5 w-5 animate-spin inline text-muted-foreground" />
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="text-center py-12 text-muted-foreground text-sm">
                  {error ? "Elenco non disponibile." : "Nessun utente trovato."}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((r) => {
                const isSelf = r.user_id === currentUser?.id;
                const fullName = [r.first_name, r.last_name].filter(Boolean).join(" ") || "—";
                return (
                  <TableRow key={r.user_id}>
                    <TableCell data-label="Nome" className="font-medium">
                      {fullName}
                      {isSelf && (
                        <span className="ml-2 text-xs text-muted-foreground">(tu)</span>
                      )}
                    </TableCell>
                    <TableCell data-label="Email" className="text-muted-foreground text-sm">{r.email || "—"}</TableCell>
                    <TableCell data-label="Registrato" className="hidden md:table-cell text-muted-foreground text-sm">
                      {new Date(r.created_at).toLocaleDateString("it-IT", {
                        day: "numeric", month: "short", year: "numeric",
                      })}
                    </TableCell>
                    <TableCell data-label="Ruoli">
                      <div className="space-y-2">
                        {([["Sistema", SYSTEM_ROLES, true], ["Socio", Object.entries(CATEGORY_ROLES), false], ["Consiglio", Object.entries(BOARD_ROLES), false]] as [string, [Role, string][], boolean][]).map(([group, list, lockSelf]) => {
                          const categoryTaken = group === "Socio" ? list.find(([role]) => r.roles.includes(role))?.[0] : undefined;
                          return <div key={group} className="flex gap-2 flex-wrap items-center">
                            <span className="text-[10px] uppercase text-muted-foreground w-16">{group}</span>
                            {list.map(([role, label]) => { const active = r.roles.includes(role); return <RoleToggle key={role} label={label.toLowerCase()} active={active}
                              disabled={loading || !!error || (lockSelf && isSelf && role === "admin") || (!!categoryTaken && categoryTaken !== role)}
                              loading={updating === `${r.user_id}:${role}`}
                              onClick={() => setPending({ userId: r.user_id, role, grant: !active, label: fullName })} />; })}
                          </div>;
                        })}
                      </div>
                      {!isSelf && (
                        <Button disabled={loading || !!error} variant="ghost" size="sm" className="mt-2 h-7 px-2 text-xs text-destructive hover:text-destructive"
                          onClick={() => setDeleting({ userId: r.user_id, label: fullName !== "—" ? fullName : r.email ?? "utente" })}>
                          <UserX className="h-3 w-3 mr-1" /> Elimina account portale
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex items-center justify-between mt-4 text-sm text-muted-foreground">
        <span>
          {total > 0
            ? `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, total)} di ${total}`
            : "0 risultati"}
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span>
            Pag. {page} / {totalPages}
          </span>
          <Button
            variant="ghost"
            size="sm"
            disabled={page >= totalPages || loading}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <DeleteAccountDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)} mode="admin"
        targetUserId={deleting?.userId} targetLabel={deleting?.label} phrase={ADMIN_DELETE_PHRASE}
        onConfirm={async () => {
          if (!deleting) return;
          const res = await adminDeleteAccount(deleting.userId);
          toast({ title: res.outcome === "already_deleted" ? "Account già eliminato" : "Account portale eliminato", description: deleting.label });
          fetchUsers();
        }} />

      <AlertDialog open={!!pending} onOpenChange={(o) => !o && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pending?.grant ? "Assegnare" : "Revocare"} ruolo {pending?.role}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pending?.grant
                ? `Stai per assegnare il ruolo "${pending?.role}" a ${pending?.label}.`
                : `Stai per revocare il ruolo "${pending?.role}" a ${pending?.label}.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction onClick={confirmToggle}>Conferma</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function RoleToggle({
  label, active, disabled, loading, onClick,
}: {
  label: string;
  active: boolean;
  disabled?: boolean;
  loading?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled || loading}
      onClick={onClick}
      title={disabled ? "Non modificabile: non puoi togliere a te stesso il ruolo admin, oppure c’è già un’altra categoria socio" : active ? "Clicca per revocare" : "Clicca per assegnare"}
      className={`text-xs uppercase tracking-wider px-2 py-1 border transition-colors ${
        active
          ? "bg-accent text-accent-foreground border-accent"
          : "bg-transparent text-muted-foreground border-border hover:border-accent hover:text-foreground"
      } ${disabled || loading ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
    >
      {loading ? "…" : label}
    </button>
  );
}