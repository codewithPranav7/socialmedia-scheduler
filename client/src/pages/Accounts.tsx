import { useEffect, useState } from "react"
import { PLATFORMS } from "../assets/assets"
import { PlusIcon, RefreshCw } from "lucide-react"
import AccountList from "../components/AccountList"
import PlatformPickerModal from "../components/PlatformPickerModal"
import toast from "react-hot-toast"
import api from "../api/axios"


const Accounts = () => {

  const [accounts, setAccounts] = useState<any[]>([])
  const [connecting, setConnecting] = useState<string | null>(null)
  const [showPlatformPicker, setShowPlatformPicker] = useState(false)
  const [syncing, setSyncing] = useState(false)

  const fetchAccounts = async (isSync = false, platform?: string | null, successMsg?: string) => {
    try {
      if(isSync){
        setSyncing(true)
        const label = platform ? platform.charAt(0).toUpperCase() + platform.slice(1) : "Social Media";
        toast.loading(`Syncing ${label} accounts...`, {id: "sync"});
        const { data: synced } = await api.get("/api/oauth/sync");
        
        if (platform && Array.isArray(synced) && !synced.some((acc: any) => acc.platform === platform)) {
          if (platform === "facebook") {
            toast.error(
              "Facebook connect failed: Meta requires a Facebook Page. Make sure you have created a Facebook Page and granted permissions.",
              { id: "sync", duration: 7000 }
            );
          } else {
            toast.error(`No ${label} account found after syncing.`, { id: "sync" });
          }
        } else {
          toast.success(successMsg || "Accounts synced!", { id: "sync" });
        }
      }

      const {data} = await api.get("/api/accounts")
      setAccounts(data)
    } catch (error: any) {
      toast.error(error?.response?.data?.message || error?.message || "Failed to load accounts");
    } finally {
      setSyncing(false)
    }
  }

  useEffect(()=>{

    const params = new URLSearchParams(window.location.search);
    const connectedPlatform = params.get("connected");
    const connectedUsername = params.get("username");
    const syncNeeded = params.get("sync") === "true";
    const errorMsg = params.get("error");

    window.history.replaceState({}, document.title, window.location.pathname)

    if(errorMsg){
      const decodedError = decodeURIComponent(errorMsg);
      if (decodedError.includes("no_facebook_pages")) {
        toast.error(
          "No Facebook Pages found! You need to create or manage a Facebook Page (personal profiles are not supported by Meta API).",
          { duration: 8000 }
        );
      } else {
        toast.error(`Connection failed: ${decodedError}`, { duration: 6000 });
      }
      fetchAccounts();
    } else if(connectedPlatform){
      const label = connectedPlatform.charAt(0).toUpperCase() + connectedPlatform.slice(1);
      const handle = connectedUsername ? ` (@${connectedUsername})` : ""
      fetchAccounts(true, connectedPlatform, `${label}${handle} connected!`)
    } else if(syncNeeded){
      fetchAccounts(true, null, "Accounts synced!")
    } else{
       fetchAccounts()
    }
   
  },[])

  const handleConnect = async (platformId: string) => {
    setConnecting(platformId);
    try {
      const { data } = await api.get(`/api/oauth/${platformId}/url`);
      window.location.href = data.url;
    } catch (error: any) {
      toast.error(error?.response?.data?.message || error?.message || `Failed to connect ${platformId}`)
      setConnecting(null)
    }
  }

  const handleDisconnect = async (accountId: string) => {
    try {
      await api.delete(`/api/accounts/${accountId}`)
      toast.success("Account disconnected")
      await fetchAccounts()
    } catch (error : any) {
      toast.error(error?.response?.data?.message || error?.message || "Failed to disconnect account")
    }
  }

  const connectedIds = accounts.map((a)=>a.platform)

  return (
    <div className="space-y-8 max-w-4xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-sm">
        <div>
          <h2 className="text-xl text-slate-900">Connected Accounts</h2>
          <p className="text-slate-500 text-sm mt-0.5">{accounts.length} of {PLATFORMS.length} platforms connected</p>
        </div>
        <div className="flex items-center gap-3 w-full sm:w-auto">
          <button 
            type="button" 
            onClick={() => fetchAccounts(true, null, "Accounts synced successfully!")} 
            disabled={syncing}
            className="flex items-center gap-2 px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-full font-medium transition-all justify-center text-sm disabled:opacity-50 cursor-pointer"
            title="Sync accounts from Zernio"
          >
            <RefreshCw className={`size-4 ${syncing ? "animate-spin text-red-500" : ""}`} /> 
            Sync Accounts
          </button>
          <button onClick={()=> setShowPlatformPicker(true)} className="flex items-center gap-2 px-5 py-2.5 bg-red-500 hover:bg-red-600 text-white rounded-full font-medium transition-all w-full sm:w-auto justify-center cursor-pointer">
            <PlusIcon className="size-4" /> Connect Account
          </button>
        </div>
      </div>

      {/* Platform picker modal */}
      {showPlatformPicker && <PlatformPickerModal connectedIds={connectedIds} connecting={connecting} onClose={()=> setShowPlatformPicker(false)} onConnect={handleConnect}/>}

      {/* Connected accounts list */}
      <AccountList accounts={accounts} onDisconnect={handleDisconnect}/>

    </div>
  )
}

export default Accounts