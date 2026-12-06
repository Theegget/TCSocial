import { handleSocialFeatures } from "./social-features.js";
import { handleMessagingRequest } from "./messaging.js";
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
const notFound=()=>json({error:"not_found"},404);
const publicPicture=(value,username)=>String(value||"").startsWith("upload:")?"/api/avatar/"+encodeURIComponent(username):value;
const bannerVersion=value=>{let hash=2166136261;for(let i=0;i<value.length;i++)hash=Math.imul(hash^value.charCodeAt(i),16777619);return (hash>>>0).toString(36)};
const publicBanner=(value,username)=>String(value||"").startsWith("upload:")?"/api/banner/"+encodeURIComponent(username)+"?v="+bannerVersion(String(value)):value;
const safeUser=row=>({username:row.username,ban_reason:row.ban_reason||"",display_name:row.display_name,bio:row.bio,profile_picture:publicPicture(row.profile_picture,row.username),banner_image:publicBanner(row.banner_image,row.username),social_links:(()=>{try{return JSON.parse(row.social_links||"{}")}catch{return {}}})(),verified:Boolean(row.verified),verification_type:row.verification_type||"account",is_tc_staff:Boolean(row.is_tc_staff),role:Number(row.role||1),is_private:Boolean(row.is_private),is_banned:row.status==="banned"});
const publicPosts=rows=>(rows||[]).map(row=>({...row,profile_picture:publicPicture(row.profile_picture,row.username)}));
const mediaSelect="COALESCE((SELECT json_group_array(json_object('id',m.id,'url','/api/media/'||m.id,'file_name',m.file_name,'mime_type',m.mime_type,'media_kind',m.media_kind,'file_size',m.file_size)) FROM social_post_media m WHERE m.post_id=p.id),'[]') AS attachments,";
export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(url.pathname==="/messages"||url.pathname==="/messages/")return env.ASSETS.fetch(new Request(new URL("/messages.html",request.url),request));
    const featuresResponse=await handleSocialFeatures(request,env,url);
    if(featuresResponse)return featuresResponse;
    const messagingResponse=await handleMessagingRequest(request,env,url);
    if(messagingResponse)return messagingResponse;
    if(url.pathname==="/api/health"&&request.method==="GET")return json({ok:true,service:"Theegget's Social"});
    if(url.pathname==="/api/presence/heartbeat"&&request.method==="POST"){
      const authorization=request.headers.get("authorization")||"",match=authorization.match(/^Bearer\s+(.+)$/i);
      if(!match)return json({error:"unauthorized"},401);
      try{
        const identityResponse=await fetch("https://accounts.theegget.com/oauth/userinfo",{headers:{authorization:"Bearer "+match[1],accept:"application/json"}});
        if(!identityResponse.ok)return json({error:"unauthorized"},401);
        const identity=await identityResponse.json();
        const user=await env.TC.prepare("SELECT id FROM users WHERE id=? AND username=? COLLATE NOCASE AND status='active' LIMIT 1").bind(Number(identity.sub),String(identity.preferred_username||"")).first();
        if(!user)return json({error:"social_account_required"},403);
        await env.TC.prepare("UPDATE users SET last_heartbeat_at=? WHERE id=?").bind(new Date().toISOString(),user.id).run();
        return json({ok:true});
      }catch(error){console.error("TC Social heartbeat failed",String(error?.message||error));return json({error:"presence_unavailable"},503)}
    }
    if((url.pathname==="/"||url.pathname==="/index.html"||url.pathname==="/u2"||url.pathname==="/u1"||url.pathname==="/u0"||url.pathname==="/verify"||/^\/(?:drafts|communities)(?:\/[a-z0-9-]+)?\/?$/.test(url.pathname))&&request.method==="GET"){
      const asset=await env.ASSETS.fetch(url.pathname==="/"||url.pathname==="/index.html"?request:new Request(new URL("/",request.url),request));
      let html=await asset.text();
      const removeAside=(input,marker)=>{const start=input.indexOf(marker);if(start<0)return input;const end=input.indexOf("</aside>",start);return end<0?input:input.slice(0,start)+input.slice(end+8)};
      html=removeAside(html,'<aside class="side-column">');
      html=removeAside(html,'<aside class="right-column">');
      html=html.replace("/styles.css?v=20261112-2","/styles.css?v=20261115-ban-notice-mobile-1");
      html=html.replace("/styles.css?v=20261113-profiles-admin-1","/styles.css?v=20261115-ban-notice-mobile-1");
      html=html.replace("/app.js?v=20261113-profiles-admin-1","/app.js?v=20261115-ban-notice-2");
      html=html.replace("</head>",'<style>.banned-profile-notice{display:flex;align-items:flex-start;gap:9px;width:100%;box-sizing:border-box;margin:0;padding:10px max(16px,calc((100vw - 1040px)/2));background:rgba(190,35,45,.10);border-bottom:1px solid rgba(220,53,69,.3);color:#ff737b;font-size:12px;font-weight:600;line-height:1.45}.banned-profile-notice svg{width:16px;height:16px;flex:0 0 16px;margin-top:1px;color:#ff626c}.banned-profile-notice span{display:flex;align-items:baseline;gap:7px;flex-wrap:wrap;min-width:0;overflow-wrap:anywhere}.banned-profile-notice strong{font-size:12px}.banned-profile-notice small{font-size:11px;font-weight:400;color:#e6a0a3;overflow-wrap:anywhere;min-width:0}@media(max-width:650px){.banned-profile-notice{gap:8px;padding:10px 14px;font-size:11px}.banned-profile-notice span{display:grid;gap:3px}.banned-profile-notice strong{font-size:11px}.banned-profile-notice small{font-size:10px;line-height:1.5}}</style></head>');
      html=html.replace("</head>",'<style>.banned-profile-notice{display:flex;align-items:center;gap:8px;padding:10px 13px;margin:0 0 14px;border-top:3px solid #dc4444;background:rgba(220,68,68,.09);color:#ff7777;font-size:13px;font-weight:600}.banned-profile-notice svg{width:16px;height:16px;flex:none}</style></head>');
      return new Response(html,{status:asset.status,headers:asset.headers});
    }
    if(url.pathname==="/app.js"&&request.method==="GET")return env.ASSETS.fetch(request);
    if(url.pathname==="/api/auth/config"&&request.method==="GET")return json({client_id:env.TC_SOCIAL_CLIENT_ID||null,redirect_uri:new URL("/auth/callback",url.origin).toString()});
    if(url.pathname.startsWith("/api/banner/")&&request.method==="GET"){
      const username=decodeURIComponent(url.pathname.slice("/api/banner/".length));
      if(!username||username.length>64)return notFound();
      try{
        let row=await env.TC.prepare("SELECT banner_image FROM users WHERE username=? COLLATE NOCASE AND status='active' LIMIT 1").bind(username).first();
        if(!row)row=await env.TC.prepare("SELECT banner_image FROM social_pages WHERE handle=? COLLATE NOCASE AND status='active' LIMIT 1").bind(username).first();
        const match=String(row?.banner_image||"").match(/^upload:(image\/(?:webp|jpeg|png)):([A-Za-z0-9+/]+={0,2})$/);
        if(!match)return notFound();
        const binary=atob(match[2]),bytes=new Uint8Array(binary.length);
        for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
        return new Response(bytes,{headers:{"content-type":match[1],"cache-control":"no-store, no-cache, must-revalidate","cdn-cache-control":"no-store","x-content-type-options":"nosniff"}});
      }catch(error){console.error("TC Social banner query failed",String(error?.message||error));return json({error:"internal_error"},500)}
    }
    if(url.pathname.startsWith("/api/avatar/")&&request.method==="GET"){
      const username=decodeURIComponent(url.pathname.slice("/api/avatar/".length));
      if(!username||username.length>64)return notFound();
      try{
        let row=await env.TC.prepare("SELECT profile_picture FROM users WHERE username=? COLLATE NOCASE AND status='active' LIMIT 1").bind(username).first();
        if(!row)row=await env.TC.prepare("SELECT profile_picture FROM social_pages WHERE handle=? COLLATE NOCASE AND status='active' LIMIT 1").bind(username).first();
        const match=String(row?.profile_picture||"").match(/^upload:(image\/(?:webp|jpeg|png)):([A-Za-z0-9+/]+={0,2})$/);
        if(!match)return notFound();
        const binary=atob(match[2]),bytes=new Uint8Array(binary.length);
        for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
        return new Response(bytes,{headers:{"content-type":match[1],"cache-control":"public, max-age=3600","x-content-type-options":"nosniff"}});
      }catch(error){console.error("TC Social avatar query failed",String(error?.message||error));return json({error:"internal_error"},500)}
    }
    if(url.pathname==="/api/identities"&&request.method==="GET"){
      const authorization=request.headers.get("authorization")||"";
      const match=authorization.match(/^Bearer\s+(.+)$/i);
      if(!match)return json({error:"unauthorized"},401);
      try{
        const identityResponse=await fetch("https://accounts.theegget.com/oauth/userinfo",{headers:{authorization:"Bearer "+match[1],accept:"application/json"}});
        if(!identityResponse.ok)return json({error:"unauthorized"},401);
        const identity=await identityResponse.json();
        const user=await env.TC.prepare("SELECT id,username,display_name,profile_picture,verified,verification_type,is_tc_staff FROM users WHERE id=? AND username=? COLLATE NOCASE AND status='active' LIMIT 1").bind(Number(identity.sub),String(identity.preferred_username||"")).first();
        if(!user)return json({error:"social_account_required"},403);
        const pages=await env.TC.prepare("SELECT p.id,p.handle,p.display_name,p.profile_picture,p.verified,p.verification_type,p.is_tc_staff FROM social_pages p JOIN social_page_managers m ON m.page_id=p.id WHERE m.user_id=? AND p.status='active' ORDER BY p.display_name COLLATE NOCASE").bind(user.id).all();
        return json({identities:[{id:"",type:"user",username:user.username,display_name:user.display_name||user.username,profile_picture:publicPicture(user.profile_picture,user.username),verified:Boolean(user.verified)},...(pages.results||[]).map(page=>({id:String(page.id),type:"page",username:page.handle,display_name:page.display_name,profile_picture:page.profile_picture,verified:Boolean(page.verified)}))]});
      }catch(error){console.error("TC Social identity list failed",String(error?.message||error));return json({error:"identities_unavailable"},503)}
    }
    if(url.pathname==="/api/posts"&&request.method==="POST"){
      const authorization=request.headers.get("authorization")||"";
      const match=authorization.match(/^Bearer\s+(.+)$/i);
      if(!match)return json({error:"unauthorized"},401);
      const storedKeys=[];
      try{
        const identityResponse=await fetch("https://accounts.theegget.com/oauth/userinfo",{headers:{authorization:"Bearer "+match[1],accept:"application/json"}});
        if(!identityResponse.ok)return json({error:"unauthorized"},401);
        const identity=await identityResponse.json();
        const username=String(identity.preferred_username||"").trim();
        if(!identity.sub||!username)return json({error:"unauthorized"},401);
        const user=await env.TC.prepare("SELECT id FROM users WHERE id=? AND username=? COLLATE NOCASE AND status='active' LIMIT 1").bind(Number(identity.sub),username).first();
        if(!user)return json({error:"social_account_required",message:"Your TC account needs an active TC Social profile before posting."},403);
        const form=await request.formData();
        const content=String(form.get("content")||"").trim();
        if(content.length>2000)return json({error:"post_too_long",message:"Posts must be 2,000 characters or fewer."},400);
        const files=form.getAll("attachments").filter(file=>file&&typeof file==="object"&&typeof file.arrayBuffer==="function"&&file.size>0);
        if(files.length>4)return json({error:"too_many_attachments",message:"Attach up to 4 files per post."},400);
        const allowed=new Set(["image/jpeg","image/png","image/webp","image/gif","video/mp4","video/webm","video/quicktime","application/pdf","text/plain","text/csv","application/zip","application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","application/vnd.openxmlformats-officedocument.presentationml.presentation"]);
        let total=0;
        for(const file of files){
          total+=file.size;
          if(!allowed.has(String(file.type||"").toLowerCase()))return json({error:"unsupported_file",message:"Use JPG, PNG, WebP, GIF, MP4, WebM, MOV, PDF, TXT, CSV, ZIP, DOCX, XLSX, or PPTX files."},415);
          if(file.size>8*1024*1024)return json({error:"file_too_large",message:"Each attachment must be 8 MB or smaller."},413);
        }
        if(total>20*1024*1024)return json({error:"attachments_too_large",message:"All attachments together must be 20 MB or smaller."},413);
        if(!content&&!files.length)return json({error:"empty_post",message:"Write something or attach a file."},400);
        const pageValue=form.get("identity_id");
        const pageId=pageValue==null||pageValue===""?null:Number(pageValue);
        if(pageId!==null){
          if(!Number.isSafeInteger(pageId)||pageId<1)return json({error:"invalid_identity"},400);
          const manager=await env.TC.prepare("SELECT p.id FROM social_pages p JOIN social_page_managers m ON m.page_id=p.id WHERE p.id=? AND m.user_id=? AND p.status='active'").bind(pageId,user.id).first();
          if(!manager)return json({error:"identity_forbidden",message:"You do not have permission to publish as that page."},403);
        }
        const createdAt=new Date().toISOString();
        const result=await env.TC.prepare("INSERT INTO social_posts (user_id,author_page_id,content,media_url,created_at) VALUES (?,?,?,NULL,?)").bind(user.id,pageId,content,createdAt).run();
        const postId=Number(result.meta?.last_row_id);
        for(const file of files){
          const mime=String(file.type).toLowerCase();
          const kind=mime.startsWith("image/")?"image":mime.startsWith("video/")?"video":"file";
          const originalName=String(file.name||"attachment").replace(/[\x00-\x1f\x7f\\/]/g,"_").slice(0,180)||"attachment";
          const key="posts/"+postId+"/"+crypto.randomUUID();
          await env.POST_MEDIA.put(key,await file.arrayBuffer(),{metadata:{contentType:mime,fileName:originalName,kind}});
          storedKeys.push(key);
          await env.TC.prepare("INSERT INTO social_post_media (post_id,storage_key,file_name,mime_type,media_kind,file_size,created_at) VALUES (?,?,?,?,?,?,?)").bind(postId,key,originalName,mime,kind,file.size,createdAt).run();
        }
        const post=await env.TC.prepare("SELECT p.id,p.content,p.media_url,p.created_at,"+mediaSelect+"COALESCE(sp.handle,u.username) AS username,COALESCE(sp.display_name,u.display_name) AS display_name,COALESCE(sp.profile_picture,u.profile_picture) AS profile_picture,COALESCE(sp.verified,u.verified,0) AS verified,COALESCE(sp.verification_type,u.verification_type,'account') AS verification_type,COALESCE(sp.is_tc_staff,u.is_tc_staff,0) AS is_tc_staff,CASE WHEN p.author_page_id IS NULL THEN u.role ELSE 1 END AS role,(SELECT COUNT(*) FROM social_reactions r WHERE r.post_id=p.id) AS reaction_count,(SELECT COUNT(*) FROM social_comments c WHERE c.post_id=p.id AND c.deleted_at IS NULL) AS comment_count FROM social_posts p JOIN users u ON u.id=p.user_id LEFT JOIN social_pages sp ON sp.id=p.author_page_id WHERE p.id=? LIMIT 1").bind(postId).first();
        return json({post:post?{...post,profile_picture:publicPicture(post.profile_picture,post.username)}:null},201);
      }catch(error){
        for(const key of storedKeys){try{await env.POST_MEDIA.delete(key)}catch{}}
        console.error("TC Social post creation failed",String(error?.message||error));
        return json({error:"internal_error"},500);
      }
    }
    if(url.pathname.startsWith("/api/media/")&&request.method==="GET"){
      const mediaId=Number(url.pathname.slice("/api/media/".length));
      if(!Number.isSafeInteger(mediaId)||mediaId<1)return notFound();
      try{
        const media=await env.TC.prepare("SELECT m.storage_key,m.file_name,m.mime_type,m.media_kind,m.post_id,p.user_id,p.author_page_id,u.is_private FROM social_post_media m JOIN social_posts p ON p.id=m.post_id JOIN users u ON u.id=p.user_id WHERE m.id=? AND p.deleted_at IS NULL").bind(mediaId).first();
        if(!media)return notFound();
        if(media.is_private&&!media.author_page_id){
          const auth=(request.headers.get("authorization")||"").match(/^Bearer\s+(.+)$/i);
          let viewerId=null;
          if(auth){
            const check=await fetch("https://accounts.theegget.com/oauth/userinfo",{headers:{authorization:"Bearer "+auth[1],accept:"application/json"}});
            if(check.ok){const info=await check.json();viewerId=Number(info.sub)||null}
          }
          if(viewerId!==Number(media.user_id)){
            const follows=viewerId?await env.TC.prepare("SELECT 1 FROM social_follows WHERE follower_id=? AND followed_id=?").bind(viewerId,media.user_id).first():null;
            if(!follows)return json({error:"forbidden"},403);
          }
        }
        const object=await env.POST_MEDIA.getWithMetadata(media.storage_key,{type:"arrayBuffer"});
        if(!object?.value)return notFound();
        const safeName=String(media.file_name||"attachment").replace(/["\\\r\n]/g,"_");
        const inline=media.media_kind==="image"||media.media_kind==="video";
        return new Response(object.value,{headers:{"content-type":media.mime_type,"content-length":String(media.file_size),"content-disposition":(inline?"inline":"attachment")+"; filename*=UTF-8''"+encodeURIComponent(safeName),"cache-control":"private, no-store","x-content-type-options":"nosniff","content-security-policy":"default-src 'none'; sandbox"}});
      }catch(error){console.error("TC Social media read failed",String(error?.message||error));return json({error:"internal_error"},500)}
    }
    if(url.pathname.startsWith("/api/follow/")&&(request.method==="GET"||request.method==="POST"||request.method==="DELETE")){
      const targetName=decodeURIComponent(url.pathname.slice("/api/follow/".length)).replace(/^@/,"");
      if(!targetName||targetName.length>64)return json({error:"invalid_username"},400);
      try{
        const targetUser=await env.TC.prepare("SELECT id FROM users WHERE username=? COLLATE NOCASE AND status='active' LIMIT 1").bind(targetName).first();
        const targetPage=targetUser?null:await env.TC.prepare("SELECT id FROM social_pages WHERE handle=? COLLATE NOCASE AND status='active' LIMIT 1").bind(targetName).first();
        if(!targetUser&&!targetPage)return notFound();
        const authorization=request.headers.get("authorization")||"";
        const match=authorization.match(/^Bearer\s+(.+)$/i);
        if(!match){if(request.method==="GET")return json({following:false});return json({error:"unauthorized"},401)}
        const identityResponse=await fetch("https://accounts.theegget.com/oauth/userinfo",{headers:{authorization:"Bearer "+match[1],accept:"application/json"}});
        if(!identityResponse.ok)return json({error:"unauthorized"},401);
        const identity=await identityResponse.json();
        const user=await env.TC.prepare("SELECT id FROM users WHERE id=? AND username=? COLLATE NOCASE AND status='active' LIMIT 1").bind(Number(identity.sub),String(identity.preferred_username||"")).first();
        if(!user)return json({error:"social_account_required"},403);
        if(targetUser){
          if(user.id===targetUser.id)return json({error:"cannot_follow_self"},400);
          if(request.method==="POST")await env.TC.prepare("INSERT OR IGNORE INTO social_follows (follower_id,followed_id) VALUES (?,?)").bind(user.id,targetUser.id).run();
          else if(request.method==="DELETE")await env.TC.prepare("DELETE FROM social_follows WHERE follower_id=? AND followed_id=?").bind(user.id,targetUser.id).run();
          const relation=await env.TC.prepare("SELECT 1 AS following FROM social_follows WHERE follower_id=? AND followed_id=?").bind(user.id,targetUser.id).first();
          return json({following:Boolean(relation),target_type:"user"});
        }
        if(request.method==="POST")await env.TC.prepare("INSERT OR IGNORE INTO social_page_follows (follower_id,page_id) VALUES (?,?)").bind(user.id,targetPage.id).run();
        else if(request.method==="DELETE")await env.TC.prepare("DELETE FROM social_page_follows WHERE follower_id=? AND page_id=?").bind(user.id,targetPage.id).run();
        const relation=await env.TC.prepare("SELECT 1 AS following FROM social_page_follows WHERE follower_id=? AND page_id=?").bind(user.id,targetPage.id).first();
        return json({following:Boolean(relation),target_type:"page"});
      }catch(error){console.error("TC Social follow request failed",String(error?.message||error));return json({error:"internal_error"},500)}
    }
    const engagementMatch=url.pathname.match(/^\/api\/posts\/(\d+)\/(comments|reactions)$/);
    if(engagementMatch){
      const postId=Number(engagementMatch[1]),kind=engagementMatch[2];
      if(!Number.isSafeInteger(postId)||postId<1)return json({error:"invalid_post"},400);
      try{
        const post=await env.TC.prepare("SELECT id FROM social_posts WHERE id=? AND deleted_at IS NULL").bind(postId).first();
        if(!post)return notFound();
        if(kind==="comments"&&request.method==="GET"){
          const result=await env.TC.prepare("SELECT c.id,c.content,c.created_at,u.username,u.display_name,u.profile_picture,u.verified,u.verification_type,u.is_tc_staff,u.role FROM social_comments c JOIN users u ON u.id=c.user_id WHERE c.post_id=? AND c.deleted_at IS NULL AND u.status='active' ORDER BY c.created_at ASC LIMIT 100").bind(postId).all();
          return json({comments:publicPosts(result.results)});
        }
        if(kind==="reactions"&&request.method==="GET"){
          const count=await env.TC.prepare("SELECT COUNT(*) AS count FROM social_reactions WHERE post_id=?").bind(postId).first();
          let reacted=false;
          const auth=request.headers.get("authorization")||"",tokenMatch=auth.match(/^Bearer\s+(.+)$/i);
          if(tokenMatch){
            const identityResponse=await fetch("https://accounts.theegget.com/oauth/userinfo",{headers:{authorization:"Bearer "+tokenMatch[1],accept:"application/json"}});
            if(identityResponse.ok){
              const identity=await identityResponse.json();
              const user=await env.TC.prepare("SELECT id FROM users WHERE id=? AND username=? COLLATE NOCASE AND status='active'").bind(Number(identity.sub),String(identity.preferred_username||"")).first();
              if(user)reacted=Boolean(await env.TC.prepare("SELECT 1 FROM social_reactions WHERE post_id=? AND user_id=?").bind(postId,user.id).first());
            }
          }
          return json({count:Number(count?.count||0),reacted});
        }
        const auth=request.headers.get("authorization")||"",tokenMatch=auth.match(/^Bearer\s+(.+)$/i);
        if(!tokenMatch)return json({error:"unauthorized"},401);
        const identityResponse=await fetch("https://accounts.theegget.com/oauth/userinfo",{headers:{authorization:"Bearer "+tokenMatch[1],accept:"application/json"}});
        if(!identityResponse.ok)return json({error:"unauthorized"},401);
        const identity=await identityResponse.json();
        const user=await env.TC.prepare("SELECT id FROM users WHERE id=? AND username=? COLLATE NOCASE AND status='active'").bind(Number(identity.sub),String(identity.preferred_username||"")).first();
        if(!user)return json({error:"social_account_required"},403);
        if(kind==="reactions"&&(request.method==="POST"||request.method==="DELETE")){
          if(request.method==="POST")await env.TC.prepare("INSERT OR IGNORE INTO social_reactions (post_id,user_id,reaction) VALUES (?,?,'like')").bind(postId,user.id).run();
          else await env.TC.prepare("DELETE FROM social_reactions WHERE post_id=? AND user_id=?").bind(postId,user.id).run();
          const count=await env.TC.prepare("SELECT COUNT(*) AS count FROM social_reactions WHERE post_id=?").bind(postId).first();
          return json({count:Number(count?.count||0),reacted:request.method==="POST"});
        }
        if(kind==="comments"&&request.method==="POST"){
          const body=await request.json().catch(()=>null);
          const content=String(body?.content||"").trim();
          if(!content)return json({error:"empty_comment",message:"Write a comment first."},400);
          if(content.length>1000)return json({error:"comment_too_long",message:"Comments must be 1,000 characters or fewer."},400);
          const createdAt=new Date().toISOString();
          const result=await env.TC.prepare("INSERT INTO social_comments (post_id,user_id,content,created_at,updated_at) VALUES (?,?,?,?,?)").bind(postId,user.id,content,createdAt,createdAt).run();
          const comment=await env.TC.prepare("SELECT c.id,c.content,c.created_at,u.username,u.display_name,u.profile_picture,u.verified,u.verification_type,u.is_tc_staff,u.role FROM social_comments c JOIN users u ON u.id=c.user_id WHERE c.id=?").bind(result.meta?.last_row_id).first();
          return json({comment:comment?{...comment,profile_picture:publicPicture(comment.profile_picture,comment.username)}:null},201);
        }
        return json({error:"method_not_allowed"},405);
      }catch(error){console.error("TC Social engagement request failed",String(error?.message||error));return json({error:"internal_error"},500)}
    }
    if(url.pathname==="/api/verification-requests"&&(request.method==="GET"||request.method==="POST")){
      const auth=request.headers.get("authorization")||"",token=auth.match(/^Bearer\s+(.+)$/i);if(!token)return json({error:"unauthorized"},401);
      try{
        const ir=await fetch("https://accounts.theegget.com/oauth/userinfo",{headers:{authorization:"Bearer "+token[1],accept:"application/json"}});if(!ir.ok)return json({error:"unauthorized"},401);
        const identity=await ir.json(),user=await env.TC.prepare("SELECT id,username,verified FROM users WHERE id=? AND username=? COLLATE NOCASE AND status='active'").bind(Number(identity.sub),String(identity.preferred_username||"")).first();if(!user)return json({error:"social_account_required"},403);
        if(request.method==="GET"){
          if(url.searchParams.get("review")==="1"){if(user.id!==1)return json({error:"forbidden"},403);const rows=await env.TC.prepare("SELECT r.id,r.verification_type,r.explanation,r.file_name,r.created_at,u.username FROM social_verification_requests r JOIN users u ON u.id=r.user_id WHERE r.status='pending' ORDER BY r.created_at ASC LIMIT 100").all();return json({requests:rows.results||[]})}
          const pending=await env.TC.prepare("SELECT id,status,created_at FROM social_verification_requests WHERE user_id=? AND status='pending' ORDER BY id DESC LIMIT 1").bind(user.id).first();return json({verified:Boolean(user.verified),request:pending||null});
        }
        if(user.verified)return json({error:"already_verified",message:"This account is already verified."},409);
        const existing=await env.TC.prepare("SELECT id FROM social_verification_requests WHERE user_id=? AND status='pending' LIMIT 1").bind(user.id).first();if(existing)return json({error:"request_pending",message:"You already have a pending verification request."},409);
        const body=await request.json().catch(()=>null);if(!body||!["account"].includes(body.verification_type))return json({error:"invalid_request"},400);
        const explanation=String(body.explanation||"").trim(),fileName=String(body.file_name||"proof").replaceAll("/","_").replaceAll(String.fromCharCode(92),"_").slice(0,120),proof=String(body.proof||"");
        if(explanation.length<20||explanation.length>1200)return json({error:"invalid_explanation",message:"Explain your request in 20–1,200 characters."},400);
        const uploaded=proof.match(/^data:(image\/(?:png|jpeg|webp)|application\/pdf);base64,([A-Za-z0-9+/]+={0,2})$/);if(!uploaded)return json({error:"invalid_proof",message:"Attach a PNG, JPG, WebP, or PDF proof file."},400);
        let decoded;try{decoded=atob(uploaded[2])}catch{return json({error:"invalid_proof"},400)}if(decoded.length>600*1024)return json({error:"proof_too_large",message:"Proof files must be 600 KB or smaller."},413);
        await env.TC.prepare("INSERT INTO social_verification_requests (user_id,verification_type,explanation,file_name,mime_type,proof_data,status,created_at) VALUES (?,?,?,?,?,?,'pending',?)").bind(user.id,body.verification_type,explanation,fileName,uploaded[1],uploaded[2],new Date().toISOString()).run();
        return json({submitted:true},201);
      }catch(error){console.error("TC Social verification request failed",String(error?.message||error));return json({error:"internal_error"},500)}
    }
    if(/^\/api\/verification-requests\/\d+\/proof$/.test(url.pathname)&&request.method==="GET"){
      const auth=request.headers.get("authorization")||"",token=auth.match(/^Bearer\s+(.+)$/i);if(!token)return json({error:"unauthorized"},401);
      try{const ir=await fetch("https://accounts.theegget.com/oauth/userinfo",{headers:{authorization:"Bearer "+token[1],accept:"application/json"}});if(!ir.ok)return json({error:"unauthorized"},401);const identity=await ir.json();if(Number(identity.sub)!==1)return json({error:"forbidden"},403);const id=Number(url.pathname.split("/")[3]),row=await env.TC.prepare("SELECT file_name,mime_type,proof_data FROM social_verification_requests WHERE id=?").bind(id).first();if(!row)return notFound();const bytes=Uint8Array.from(atob(row.proof_data),c=>c.charCodeAt(0));return new Response(bytes,{headers:{"content-type":row.mime_type,"content-disposition":'inline; filename="'+row.file_name.replace(/["\\\\]/g,"_")+'"',"cache-control":"no-store","x-content-type-options":"nosniff"}})}catch(error){console.error("TC Social proof read failed",String(error?.message||error));return json({error:"internal_error"},500)}
    }
    if(/^\/api\/verification-requests\/\d+$/.test(url.pathname)&&request.method==="PATCH"){
      const auth=request.headers.get("authorization")||"",token=auth.match(/^Bearer\s+(.+)$/i);if(!token)return json({error:"unauthorized"},401);
      try{const ir=await fetch("https://accounts.theegget.com/oauth/userinfo",{headers:{authorization:"Bearer "+token[1],accept:"application/json"}});if(!ir.ok)return json({error:"unauthorized"},401);const identity=await ir.json();if(Number(identity.sub)!==1)return json({error:"forbidden"},403);const body=await request.json().catch(()=>null);if(!body||!["approved","rejected"].includes(body.status))return json({error:"invalid_status"},400);const id=Number(url.pathname.split("/").pop()),item=await env.TC.prepare("SELECT user_id,verification_type,status FROM social_verification_requests WHERE id=?").bind(id).first();if(!item||item.status!=="pending")return json({error:"request_not_pending"},404);if(body.status==="approved")await env.TC.prepare("UPDATE users SET verified=1,verification_type=? WHERE id=?").bind("account",item.user_id).run();await env.TC.prepare("UPDATE social_verification_requests SET status=?,reviewed_at=? WHERE id=?").bind(body.status,new Date().toISOString(),id).run();return json({updated:true,status:body.status})}catch(error){console.error("TC Social verification review failed",String(error?.message||error));return json({error:"internal_error"},500)}
    }
    if(url.pathname==="/api/verification"&&request.method==="POST"){
      const authorization=request.headers.get("authorization")||"",match=authorization.match(/^Bearer\s+(.+)$/i);
      if(!match)return json({error:"unauthorized"},401);
      try{
        const identityResponse=await fetch("https://accounts.theegget.com/oauth/userinfo",{headers:{authorization:"Bearer "+match[1],accept:"application/json"}});
        if(!identityResponse.ok)return json({error:"unauthorized"},401);
        const identity=await identityResponse.json();
        if(Number(identity.sub)!==1)return json({error:"forbidden"},403);
        const body=await request.json().catch(()=>null);
        if(!body||!["user","page"].includes(body.type)||typeof body.username!=="string"||typeof body.verified!=="boolean"||!["account","staff"].includes(body.verification_type)||body.staff!==undefined&&typeof body.staff!=="boolean")return json({error:"invalid_body"},400);
        const table=body.type==="user"?"users":"social_pages",nameColumn=body.type==="user"?"username":"handle";
        const result=body.staff!==undefined
          ?await env.TC.prepare("UPDATE "+table+" SET verified=?,verification_type=?,is_tc_staff=? WHERE "+nameColumn+"=? COLLATE NOCASE AND status='active'").bind(body.verified?1:0,body.verified?body.verification_type:"account",(body.staff||body.verification_type==="staff")?1:0,body.username).run()
          :await env.TC.prepare("UPDATE "+table+" SET verified=?,verification_type=? WHERE "+nameColumn+"=? COLLATE NOCASE AND status='active'").bind(body.verified?1:0,body.verified?body.verification_type:"account",body.username).run();
        if(!result.meta?.changes)return notFound();
        return json({verified:body.verified});
      }catch(error){console.error("TC Social verification update failed",String(error?.message||error));return json({error:"internal_error"},500)}
    }
    if(url.pathname==="/api/pages"&&request.method==="POST"){
      const authorization=request.headers.get("authorization")||"";
      const match=authorization.match(/^Bearer\s+(.+)$/i);
      if(!match)return json({error:"unauthorized"},401);
      try{
        const identityResponse=await fetch("https://accounts.theegget.com/oauth/userinfo",{headers:{authorization:"Bearer "+match[1],accept:"application/json"}});
        if(!identityResponse.ok)return json({error:"unauthorized"},401);
        const identity=await identityResponse.json();
        const user=await env.TC.prepare("SELECT id FROM users WHERE id=? AND username=? COLLATE NOCASE AND status=?").bind(Number(identity.sub),String(identity.preferred_username||""),"active").first();
        if(!user)return json({error:"social_account_required"},403);
        const body=await request.json().catch(()=>null);
        if(!body||typeof body!=="object"||Array.isArray(body))return json({error:"invalid_body"},400);
        const handle=String(body.handle||"").trim(),displayName=String(body.display_name||"").trim(),bio=String(body.bio||"").trim();
        if(!/^[A-Za-z0-9_]{3,24}$/.test(handle)||handle.toLowerCase()==="tc")return json({error:"invalid_handle",message:"Page handles must be 3 to 24 letters, numbers, or underscores. @TC is reserved."},400);
        if(!displayName||displayName.length>80)return json({error:"invalid_display_name",message:"Page name is required and must be 80 characters or fewer."},400);
        if(bio.length>500)return json({error:"bio_too_long",message:"Page bio must be 500 characters or fewer."},400);
        const picture=String(body.profile_picture||"").trim();
        const uploaded=picture.match(/^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/]+={0,2})$/);
        if(!uploaded)return json({error:"icon_required",message:"Choose a PNG, JPEG, or WebP icon for your page."},400);
        let decoded;try{decoded=atob(uploaded[2])}catch{return json({error:"invalid_image"},400)}
        if(decoded.length>400000)return json({error:"image_too_large",message:"The resized icon must be 400 KB or smaller."},413);
        const storedPicture="upload:"+uploaded[1]+":"+uploaded[2];
        const now=new Date().toISOString();
        const result=await env.TC.prepare("INSERT INTO social_pages (handle,display_name,bio,profile_picture,owner_user_id,status,created_at) VALUES (?,?,?,?,?,?,?)").bind(handle,displayName,bio||null,storedPicture,user.id,"active",now).run();
        const pageId=Number(result.meta?.last_row_id);
        if(!pageId)return json({error:"page_creation_failed"},500);
        await env.TC.prepare("INSERT INTO social_page_managers (page_id,user_id,role,created_at) VALUES (?,?,?,?)").bind(pageId,user.id,"owner",now).run();
        return json({created:true,page:{id:pageId,username:handle,display_name:displayName,bio:bio||null,profile_picture:"/api/avatar/"+encodeURIComponent(handle),is_page:true}},201);
      }catch(error){
        if(String(error?.message||"").includes("UNIQUE"))return json({error:"handle_taken",message:"That page handle is already taken."},409);
        console.error("TC Social page creation failed",String(error?.message||error));
        return json({error:"internal_error"},500);
      }
    }

    const pageClaimMatch=url.pathname.match(/^\/api\/pages\/(\d+)\/(claim|unclaim)$/);
    if(pageClaimMatch&&request.method==="POST"){
      const pageId=Number(pageClaimMatch[1]),action=pageClaimMatch[2];
      if(!Number.isSafeInteger(pageId)||pageId<1)return json({error:"invalid_page"},400);
      const authorization=request.headers.get("authorization")||"";
      const match=authorization.match(/^Bearer\s+(.+)$/i);
      if(!match)return json({error:"unauthorized"},401);
      try{
        const identityResponse=await fetch("https://accounts.theegget.com/oauth/userinfo",{headers:{authorization:"Bearer "+match[1],accept:"application/json"}});
        if(!identityResponse.ok)return json({error:"unauthorized"},401);
        const identity=await identityResponse.json();
        const user=await env.TC.prepare("SELECT id FROM users WHERE id=? AND username=? COLLATE NOCASE AND status='active'").bind(Number(identity.sub),String(identity.preferred_username||"")).first();
        if(!user)return json({error:"social_account_required"},403);
        const page=await env.TC.prepare("SELECT id FROM social_pages WHERE id=? AND status='active'").bind(pageId).first();
        if(!page)return notFound();
        if(action==="unclaim"){
          if(pageId===1)return json({error:"protected_page",message:"The official page cannot be unclaimed."},403);
          const owner=await env.TC.prepare("SELECT 1 AS allowed FROM social_page_managers WHERE page_id=? AND user_id=? AND role='owner'").bind(pageId,user.id).first();
          if(!owner)return json({error:"not_page_owner"},403);
          await env.TC.prepare("DELETE FROM social_page_managers WHERE page_id=?").bind(pageId).run();
          return json({unclaimed:true});
        }
        const result=await env.TC.prepare("INSERT INTO social_page_managers (page_id,user_id,role,created_at) SELECT ?,?,'owner',? WHERE NOT EXISTS (SELECT 1 FROM social_page_managers WHERE page_id=? AND role='owner')").bind(pageId,user.id,new Date().toISOString(),pageId).run();
        if(!result.meta?.changes)return json({error:"already_claimed",message:"This page already has an owner."},409);
        return json({claimed:true});
      }catch(error){
        if(String(error?.message||"").includes("UNIQUE"))return json({error:"already_claimed",message:"This page already has an owner."},409);
        console.error("TC Social page ownership update failed",String(error?.message||error));
        return json({error:"internal_error"},500);
      }
    }
    if(url.pathname.startsWith("/api/pages/")&&request.method==="PATCH"){
      const pageId=Number(url.pathname.slice("/api/pages/".length));
      if(!Number.isSafeInteger(pageId)||pageId<1)return json({error:"invalid_page"},400);
      const authorization=request.headers.get("authorization")||"";
      const match=authorization.match(/^Bearer\s+(.+)$/i);
      if(!match)return json({error:"unauthorized"},401);
      try{
        const identityResponse=await fetch("https://accounts.theegget.com/oauth/userinfo",{headers:{authorization:"Bearer "+match[1],accept:"application/json"}});
        if(!identityResponse.ok)return json({error:"unauthorized"},401);
        const identity=await identityResponse.json();
        const userId=Number(identity.sub);
        const manager=await env.TC.prepare("SELECT role FROM social_page_managers WHERE page_id=? AND user_id=?").bind(pageId,userId).first();
        if(userId!==1&&(!manager||!["owner","admin"].includes(manager.role)))return json({error:"forbidden"},403);
        const page=await env.TC.prepare("SELECT id,handle,display_name,bio,profile_picture,banner_image FROM social_pages WHERE id=? AND status='active'").bind(pageId).first();
        if(!page)return notFound();
        const body=await request.json().catch(()=>null);
        if(!body||typeof body!=="object"||Array.isArray(body))return json({error:"invalid_body"},400);
        const displayName=String(body.display_name??page.display_name).trim();
        const handle=String(body.handle??page.handle).trim();
        const bio=String(body.bio??page.bio??"").trim();
        if(bio.length>500)return json({error:"bio_too_long",message:"Page bio must be 500 characters or fewer."},400);
        if(!displayName||displayName.length>80)return json({error:"invalid_display_name"},400);
        if(!/^[A-Za-z0-9_]{3,24}$/.test(handle)&&handle.toLowerCase()!=="tc")return json({error:"invalid_handle",message:"Handles must be 3–24 letters, numbers, or underscores. @TC is reserved."},400);
        let picture=Object.prototype.hasOwnProperty.call(body,"profile_picture")?(body.profile_picture==null||String(body.profile_picture).trim()===""?null:String(body.profile_picture).trim()):page.profile_picture;
        let banner=Object.prototype.hasOwnProperty.call(body,"banner_image")?(body.banner_image==null||String(body.banner_image).trim()===""?null:String(body.banner_image).trim()):page.banner_image;
        if(picture&&picture.startsWith("data:")){
          const uploaded=picture.match(/^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/]+={0,2})$/);
          if(!uploaded)return json({error:"invalid_image"},400);
          let decoded;try{decoded=atob(uploaded[2])}catch{return json({error:"invalid_image"},400)}
          if(decoded.length>400000)return json({error:"image_too_large"},413);
          picture="upload:"+uploaded[1]+":"+uploaded[2];
        }
        if(picture&&!picture.startsWith("upload:")){
          let imageUrl;try{imageUrl=new URL(picture)}catch{return json({error:"invalid_profile_picture_url"},400)}
          if(imageUrl.protocol!=="https:")return json({error:"invalid_profile_picture_url"},400);
          if(picture.length>2048)return json({error:"profile_picture_url_too_long"},400);
        }
        if(banner&&banner.startsWith("data:")){
          const uploaded=banner.match(/^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/]+={0,2})$/);
          if(!uploaded)return json({error:"invalid_image"},400);
          let decoded;try{decoded=atob(uploaded[2])}catch{return json({error:"invalid_image"},400)}
          if(decoded.length>400000)return json({error:"image_too_large"},413);
          banner="upload:"+uploaded[1]+":"+uploaded[2];
        }
        if(banner&&!banner.startsWith("upload:")){
          let imageUrl;try{imageUrl=new URL(banner)}catch{return json({error:"invalid_banner_url"},400)}
          if(imageUrl.protocol!=="https:"||banner.length>2048)return json({error:"invalid_banner_url"},400);
        }
        await env.TC.prepare("UPDATE social_pages SET handle=?,display_name=?,bio=?,profile_picture=?,banner_image=? WHERE id=?").bind(handle,displayName,bio||null,picture,banner,pageId).run();
        return json({profile:{id:pageId,username:handle,display_name:displayName,bio:bio||null,profile_picture:publicPicture(picture,handle),banner_image:publicBanner(banner,handle),is_page:true,can_manage:true}});
      }catch(error){
        if(String(error?.message||"").includes("UNIQUE"))return json({error:"handle_taken",message:"That handle is already in use."},409);
        console.error("TC Social page update failed",String(error?.message||error));
        return json({error:"internal_error"},500);
      }
    }
    if((url.pathname==="/api/profile/me"||(/^\/api\/profile\/[^/]+$/.test(url.pathname)&&url.pathname!=="/api/profile"))&&request.method==="PATCH"){
      const authorization=request.headers.get("authorization")||"";
      const match=authorization.match(/^Bearer\s+(.+)$/i);
      if(!match)return json({error:"unauthorized"},401);
      try{
        const identityResponse=await fetch("https://accounts.theegget.com/oauth/userinfo",{headers:{authorization:"Bearer "+match[1],accept:"application/json"}});
        if(!identityResponse.ok)return json({error:"unauthorized"},401);
        const identity=await identityResponse.json();
        const signedInUsername=String(identity.preferred_username||"").trim();
        if(!identity.sub||!signedInUsername)return json({error:"unauthorized"},401);
        const userId=Number(identity.sub);
        const targetUsername=url.pathname==="/api/profile/me"?signedInUsername:decodeURIComponent(url.pathname.slice("/api/profile/".length)).replace(/^@/,"");
        const target=await env.TC.prepare("SELECT id,username FROM users WHERE username=? COLLATE NOCASE AND status='active' LIMIT 1").bind(targetUsername).first();
        if(!target)return notFound();
        if(userId!==1&&Number(target.id)!==userId)return json({error:"forbidden"},403);
        const username=target.username;
        const body=await request.json().catch(()=>null);
        if(!body||typeof body!=="object"||Array.isArray(body))return json({error:"invalid_body"},400);
        const displayName=body.display_name==null||String(body.display_name).trim()===""?null:String(body.display_name).trim();
        const bio=body.bio==null||String(body.bio).trim()===""?null:String(body.bio).trim();
        let picture=Object.prototype.hasOwnProperty.call(body,"profile_picture")?(body.profile_picture==null||String(body.profile_picture).trim()===""?null:String(body.profile_picture).trim()):undefined;
        const isPrivate=Object.prototype.hasOwnProperty.call(body,"is_private")?Boolean(body.is_private):undefined;
        let banner=Object.prototype.hasOwnProperty.call(body,"banner_image")?(body.banner_image==null||String(body.banner_image).trim()===""?null:String(body.banner_image).trim()):undefined;
        if(picture&&picture.startsWith("data:")){
          const uploaded=picture.match(/^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/]+={0,2})$/);
          if(!uploaded)return json({error:"invalid_image"},400);
          let decoded;
          try{decoded=atob(uploaded[2])}catch{return json({error:"invalid_image"},400)}
          if(decoded.length>400000)return json({error:"image_too_large"},413);
          picture="upload:"+uploaded[1]+":"+uploaded[2];
        }
        if(banner&&banner.startsWith("data:")){
          const uploaded=banner.match(/^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/]+={0,2})$/);
          if(!uploaded)return json({error:"invalid_image"},400);
          let decoded;try{decoded=atob(uploaded[2])}catch{return json({error:"invalid_image"},400)}
          if(decoded.length>400000)return json({error:"image_too_large"},413);
          banner="upload:"+uploaded[1]+":"+uploaded[2];
        }
        if(banner&&!banner.startsWith("upload:")){
          let imageUrl;try{imageUrl=new URL(banner)}catch{return json({error:"invalid_banner_url"},400)}
          if(imageUrl.protocol!=="https:"||banner.length>2048)return json({error:"invalid_banner_url"},400);
        }
        if(displayName&&displayName.length>80)return json({error:"display_name_too_long",message:"Display name must be 80 characters or fewer."},400);
        if(bio&&bio.length>500)return json({error:"bio_too_long",message:"Bio must be 500 characters or fewer."},400);
        if(picture&&!picture.startsWith("upload:")){
          if(picture.length>2048)return json({error:"profile_picture_url_too_long"},400);
          let imageUrl;
          try{imageUrl=new URL(picture)}catch{return json({error:"invalid_profile_picture_url",message:"Profile picture must be a valid HTTPS image URL."},400)}
          if(imageUrl.protocol!=="https:")return json({error:"invalid_profile_picture_url",message:"Profile picture must use HTTPS."},400);
        }
        await env.TC.prepare("UPDATE users SET display_name=?,bio=?,is_private=COALESCE(?,is_private),profile_picture=CASE WHEN ?=1 THEN ? ELSE profile_picture END,banner_image=CASE WHEN ?=1 THEN ? ELSE banner_image END,social_links=COALESCE(?,social_links) WHERE id=? AND status='active'").bind(displayName,bio,isPrivate===undefined?null:(isPrivate?1:0),Object.prototype.hasOwnProperty.call(body,"profile_picture")?1:0,picture??null,Object.prototype.hasOwnProperty.call(body,"banner_image")?1:0,banner??null,Object.prototype.hasOwnProperty.call(body,"social_links")?JSON.stringify((()=>{const input=body.social_links;if(!input||typeof input!=="object"||Array.isArray(input))throw new Error("invalid_social_links");const allowed=["youtube","instagram","tiktok","spotify","twitch","website"],output={};for(const key of allowed){const entry=input[key];const value=String(typeof entry==="string"?entry:(entry&&typeof entry==="object"?entry.url:"")||"").trim();if(!value)continue;if(value.length>500)throw new Error("invalid_social_link");let parsed;try{parsed=new URL(value)}catch{throw new Error("invalid_social_link")}if(parsed.protocol!=="https:")throw new Error("invalid_social_link");const label=String((entry&&typeof entry==="object"?entry.label:"")||"").trim().slice(0,40);output[key]={url:parsed.toString(),label}}return output})()):null,target.id).run();
        const updated=await env.TC.prepare("SELECT username,display_name,bio,profile_picture,banner_image,social_links,verified,verification_type,is_tc_staff,is_private FROM users WHERE id=? AND status='active'").bind(target.id).first();
        if(!updated)return notFound();
        return json({profile:safeUser(updated)});
      }catch(error){
        console.error("TC Social profile update failed",String(error?.message||error));
        return json({error:"internal_error"},500);
      }
    }
    if(url.pathname==="/api/profile"||url.pathname==="/api/profile/")return json({error:"username_required"},400);
    if(url.pathname.startsWith("/api/profile/")&&request.method==="GET"){
      const parts=url.pathname.split("/").filter(Boolean);
      const username=decodeURIComponent(parts[2]||"").replace(/^@/,"");
      if(!username||username.length>64)return json({error:"invalid_username"},400);
      try{
        const user=await env.TC.prepare("SELECT id,username,display_name,bio,profile_picture,banner_image,social_links,verified,verification_type,is_tc_staff,role,is_private,last_heartbeat_at,status FROM users WHERE username=? COLLATE NOCASE AND status IN ('active','banned') LIMIT 1").bind(username).first();
        if(!user){
          const page=await env.TC.prepare("SELECT id,handle,display_name,bio,profile_picture,banner_image,verified,verification_type,is_tc_staff,owner_user_id FROM social_pages WHERE handle=? COLLATE NOCASE AND status='active' LIMIT 1").bind(username).first();
          if(!page)return notFound();
          if(parts.length===3){
            let canManage=false,canVerify=false,canClaim=false,canUnclaim=false;
            const auth=request.headers.get("authorization")||"";
            const tokenMatch=auth.match(/^Bearer\s+(.+)$/i);
            if(tokenMatch){
              try{
                const identityResponse=await fetch("https://accounts.theegget.com/oauth/userinfo",{headers:{authorization:"Bearer "+tokenMatch[1],accept:"application/json"}});
                if(identityResponse.ok){
                  const identity=await identityResponse.json();
                  canVerify=Number(identity.sub)===1;
                  const manager=await env.TC.prepare("SELECT role FROM social_page_managers WHERE page_id=? AND user_id=?").bind(page.id,Number(identity.sub)).first();
                  canManage=Number(identity.sub)===1||Boolean(manager&&["owner","admin"].includes(manager.role));canUnclaim=Boolean(manager?.role==="owner"&&page.id!==1);canClaim=!manager&&!await env.TC.prepare("SELECT 1 AS claimed FROM social_page_managers WHERE page_id=? AND role='owner' LIMIT 1").bind(page.id).first();
                }
              }catch{}
            }
            const followers=await env.TC.prepare("SELECT COUNT(*) AS count FROM social_page_follows WHERE page_id=?").bind(page.id).first();const creator=await env.TC.prepare("SELECT username,display_name,profile_picture,is_private FROM users WHERE id=? AND status=?").bind(page.owner_user_id,"active").first();const creatorInfo=creator&&!creator.is_private?{username:creator.username,display_name:creator.display_name||creator.username,profile_picture:publicPicture(creator.profile_picture,creator.username)}:null;return json({profile:{id:page.id,username:page.handle,display_name:page.display_name,bio:page.bio||null,profile_picture:publicPicture(page.profile_picture,page.handle),banner_image:publicBanner(page.banner_image,page.handle),verified:Boolean(page.verified),verification_type:page.verification_type||"account",is_tc_staff:Boolean(page.is_tc_staff),is_page:true,creator:creatorInfo,can_manage:canManage,can_verify:canVerify,can_claim:canClaim,can_unclaim:canUnclaim,follower_count:Number(followers?.count||0),is_online:false}});return json({profile:{id:page.id,username:page.handle,display_name:page.display_name,bio:page.bio||null,profile_picture:publicPicture(page.profile_picture,page.handle),banner_image:publicBanner(page.banner_image,page.handle),verified:Boolean(page.verified),verification_type:page.verification_type||"account",is_tc_staff:Boolean(page.is_tc_staff),is_page:true,can_manage:canManage,can_verify:canVerify,follower_count:Number(followers?.count||0),is_online:false}});
          }
          if(parts.length===4&&parts[3]==="posts"){
            const pagePosts=await env.TC.prepare("SELECT p.id,p.content,p.media_url,p.created_at,COALESCE((SELECT json_group_array(json_object('id',m.id,'url','/api/media/'||m.id,'file_name',m.file_name,'mime_type',m.mime_type,'media_kind',m.media_kind,'file_size',m.file_size)) FROM social_post_media m WHERE m.post_id=p.id),'[]') AS attachments,sp.handle AS username,sp.display_name,sp.profile_picture,sp.verified,sp.verification_type,sp.is_tc_staff,(SELECT COUNT(*) FROM social_reactions r WHERE r.post_id=p.id) AS reaction_count,(SELECT COUNT(*) FROM social_comments c WHERE c.post_id=p.id AND c.deleted_at IS NULL) AS comment_count FROM social_posts p JOIN social_pages sp ON sp.id=p.author_page_id WHERE p.author_page_id=? AND p.deleted_at IS NULL ORDER BY p.created_at DESC LIMIT 30").bind(page.id).all();
            return json({posts:publicPosts(pagePosts.results)});
          }
          return notFound();
        }
        try{
          const accountStatusResponse=await fetch("https://accounts.theegget.com/api/public/account-status/"+user.id,{cf:{cacheTtl:0}});
          if(accountStatusResponse.ok){
            const accountStatus=await accountStatusResponse.json();
            if(accountStatus.is_banned){user.status="banned";user.ban_reason=String(accountStatus.ban_reason||"").slice(0,240)}
          }
        }catch(error){console.error("Social account ban status lookup failed",String(error?.message||error))}
        if(user.is_private&&user.status!=="banned"){
          let canView=false;
          const authorization=request.headers.get("authorization")||"",viewerToken=authorization.match(/^Bearer\s+(.+)$/i);
          if(viewerToken){
            const identityResponse=await fetch("https://accounts.theegget.com/oauth/userinfo",{headers:{authorization:"Bearer "+viewerToken[1],accept:"application/json"}});
            if(identityResponse.ok){
              const identity=await identityResponse.json();
              const viewer=await env.TC.prepare("SELECT id FROM users WHERE id=? AND username=? COLLATE NOCASE AND status='active' LIMIT 1").bind(Number(identity.sub),String(identity.preferred_username||"")).first();
              if(viewer?.id===user.id||Number(identity.sub)===1)canView=true;
              else if(viewer)canView=Boolean(await env.TC.prepare("SELECT 1 FROM social_follows WHERE follower_id=? AND followed_id=?").bind(viewer.id,user.id).first());
            }
          }
          if(!canView)return json({error:"private_profile",message:"This profile is private."},403);
        }
        if(parts.length===3){let canVerify=false,canEdit=false;const auth=request.headers.get("authorization")||"",tokenMatch=auth.match(/^Bearer\s+(.+)$/i);if(tokenMatch){const identityResponse=await fetch("https://accounts.theegget.com/oauth/userinfo",{headers:{authorization:"Bearer "+tokenMatch[1],accept:"application/json"}});if(identityResponse.ok){const identity=await identityResponse.json();canVerify=Number(identity.sub)===1;canEdit=canVerify||Number(identity.sub)===user.id;}}const followers=await env.TC.prepare("SELECT COUNT(*) AS count FROM social_follows WHERE followed_id=?").bind(user.id).first();return json({profile:{...safeUser(user),is_page:false,can_verify:canVerify,can_edit:canEdit,follower_count:Number(followers?.count||0)}});}
        if(parts.length===4&&parts[3]==="posts"){
          const result=await env.TC.prepare("SELECT p.id,p.content,p.media_url,p.created_at,COALESCE((SELECT json_group_array(json_object('id',m.id,'url','/api/media/'||m.id,'file_name',m.file_name,'mime_type',m.mime_type,'media_kind',m.media_kind,'file_size',m.file_size)) FROM social_post_media m WHERE m.post_id=p.id),'[]') AS attachments,u.username,u.display_name,u.profile_picture,u.verified,u.verification_type,u.is_tc_staff,u.role,(SELECT COUNT(*) FROM social_reactions r WHERE r.post_id=p.id) AS reaction_count,(SELECT COUNT(*) FROM social_comments c WHERE c.post_id=p.id AND c.deleted_at IS NULL) AS comment_count FROM social_posts p JOIN users u ON u.id=p.user_id WHERE p.user_id=? AND p.author_page_id IS NULL AND p.deleted_at IS NULL ORDER BY p.created_at DESC LIMIT 30").bind(user.id).all();
          return json({posts:publicPosts(result.results)});
        }
        return notFound();
      }catch(error){console.error("TC Social profile query failed",String(error?.message||error));return json({error:"internal_error"},500)}
    }
    if(url.pathname==="/api/feed"&&request.method==="GET"){
      const authorization=request.headers.get("authorization")||"";
      const match=authorization.match(/^Bearer\s+(.+)$/i);
      if(!match)return json({posts:[]});
      try{
        const identityResponse=await fetch("https://accounts.theegget.com/oauth/userinfo",{headers:{authorization:"Bearer "+match[1],accept:"application/json"}});
        if(!identityResponse.ok)return json({error:"unauthorized"},401);
        const identity=await identityResponse.json();
        const user=await env.TC.prepare("SELECT id FROM users WHERE id=? AND username=? COLLATE NOCASE AND status='active' LIMIT 1").bind(Number(identity.sub),String(identity.preferred_username||"")).first();
        if(!user)return json({posts:[]});
        const result=await env.TC.prepare("SELECT p.id,p.content,p.media_url,p.created_at,COALESCE((SELECT json_group_array(json_object('id',m.id,'url','/api/media/'||m.id,'file_name',m.file_name,'mime_type',m.mime_type,'media_kind',m.media_kind,'file_size',m.file_size)) FROM social_post_media m WHERE m.post_id=p.id),'[]') AS attachments,COALESCE(sp.handle,u.username) AS username,COALESCE(sp.display_name,u.display_name) AS display_name,COALESCE(sp.profile_picture,u.profile_picture) AS profile_picture,COALESCE(sp.verified,u.verified,0) AS verified,COALESCE(sp.verification_type,u.verification_type,'account') AS verification_type,COALESCE(sp.is_tc_staff,u.is_tc_staff,0) AS is_tc_staff,CASE WHEN p.author_page_id IS NULL THEN u.role ELSE 1 END AS role,(SELECT COUNT(*) FROM social_reactions r WHERE r.post_id=p.id) AS reaction_count,(SELECT COUNT(*) FROM social_comments c WHERE c.post_id=p.id AND c.deleted_at IS NULL) AS comment_count FROM social_posts p JOIN users u ON u.id=p.user_id LEFT JOIN social_pages sp ON sp.id=p.author_page_id WHERE p.deleted_at IS NULL AND u.status='active' AND ((p.author_page_id IS NULL AND EXISTS(SELECT 1 FROM social_follows f WHERE f.follower_id=? AND f.followed_id=p.user_id)) OR (p.author_page_id IS NOT NULL AND EXISTS(SELECT 1 FROM social_page_follows pf WHERE pf.follower_id=? AND pf.page_id=p.author_page_id))) ORDER BY p.created_at DESC LIMIT 50").bind(user.id,user.id).all();
        return json({posts:publicPosts(result.results)});
      }catch(error){console.error("TC Social followed feed failed",String(error?.message||error));return json({error:"internal_error"},500)}
    }
    if(url.pathname==="/api/search"&&request.method==="GET"){
      const query=String(url.searchParams.get("q")||"").trim().slice(0,48);
      if(query.length<2)return json({results:[]});
      const pattern="%"+query.replace(/[%_\\]/g,"\\$&")+"%";
      try{
        const users=await env.TC.prepare("SELECT username,display_name,profile_picture,verified,'user' AS type,(SELECT COUNT(*) FROM social_follows f WHERE f.followed_id=users.id) AS follower_count FROM users WHERE status='active' AND is_private=0 AND (username LIKE ? ESCAPE '\\' OR display_name LIKE ? ESCAPE '\\') ORDER BY follower_count DESC,username COLLATE NOCASE LIMIT 20").bind(pattern,pattern).all();
        const pages=await env.TC.prepare("SELECT handle AS username,display_name,profile_picture,verified,'page' AS type,(SELECT COUNT(*) FROM social_page_follows f WHERE f.page_id=social_pages.id) AS follower_count FROM social_pages WHERE status='active' AND (handle LIKE ? ESCAPE '\\' OR display_name LIKE ? ESCAPE '\\') ORDER BY follower_count DESC,display_name COLLATE NOCASE LIMIT 20").bind(pattern,pattern).all();
        const results=[...(users.results||[]),...(pages.results||[])].sort((a,b)=>Number(b.follower_count)-Number(a.follower_count)).slice(0,25).map(item=>({...item,profile_picture:publicPicture(item.profile_picture,item.username)}));
        return json({results});
      }catch(error){console.error("TC Social search failed",String(error?.message||error));return json({error:"internal_error"},500)}
    }
    if(url.pathname==="/api/recommendations"&&request.method==="GET"){
      const authorization=request.headers.get("authorization")||"",match=authorization.match(/^Bearer\s+(.+)$/i);
      if(!match)return json({recommendations:[]});
      try{
        const identityResponse=await fetch("https://accounts.theegget.com/oauth/userinfo",{headers:{authorization:"Bearer "+match[1],accept:"application/json"}});
        if(!identityResponse.ok)return json({recommendations:[]});
        const identity=await identityResponse.json();
        const viewer=await env.TC.prepare("SELECT id FROM users WHERE id=? AND username=? COLLATE NOCASE AND status='active' LIMIT 1").bind(Number(identity.sub),String(identity.preferred_username||"")).first();
        if(!viewer)return json({recommendations:[]});
        const follows=await env.TC.prepare("SELECT (SELECT COUNT(*) FROM social_follows WHERE follower_id=?) + (SELECT COUNT(*) FROM social_page_follows WHERE follower_id=?) AS total").bind(viewer.id,viewer.id).first();
        let users,pages,combined;
        if(Number(follows?.total||0)===0){
          const randomAccounts=await env.TC.prepare("SELECT * FROM (SELECT u.username,u.display_name,u.profile_picture,u.verified,u.verification_type,u.is_tc_staff,u.role,'user' AS type FROM users u WHERE u.status='active' AND u.is_private=0 UNION ALL SELECT p.handle AS username,p.display_name,p.profile_picture,p.verified,p.verification_type,p.is_tc_staff,1 AS role,'page' AS type FROM social_pages p WHERE p.status='active') ORDER BY RANDOM() LIMIT 3").all();
          combined=randomAccounts.results||[];
        }else{
          users=await env.TC.prepare("WITH followed_users AS (SELECT followed_id AS id FROM social_follows WHERE follower_id=?), follows_tc AS (SELECT 1 AS yes FROM social_page_follows pf JOIN social_pages sp ON sp.id=pf.page_id WHERE pf.follower_id=? AND sp.handle='TC' COLLATE NOCASE LIMIT 1) SELECT u.username,u.display_name,u.profile_picture,u.verified,u.verification_type,u.is_tc_staff,u.role,'user' AS type,(SELECT COUNT(*) FROM social_follows f WHERE f.followed_id=u.id) AS follower_count,((SELECT COUNT(DISTINCT followed_by.followed_id) FROM social_follows followed_by JOIN followed_users fu ON fu.id=followed_by.follower_id WHERE followed_by.followed_id=u.id)+(CASE WHEN u.is_tc_staff=1 AND EXISTS(SELECT 1 FROM follows_tc) THEN 3 ELSE 0 END)) AS recommendation_score FROM users u WHERE u.status='active' AND u.is_private=0 AND NOT EXISTS(SELECT 1 FROM social_follows existing WHERE existing.follower_id=? AND existing.followed_id=u.id) AND ((EXISTS(SELECT 1 FROM social_follows connection WHERE connection.followed_id=u.id AND connection.follower_id IN (SELECT id FROM followed_users))) OR (u.is_tc_staff=1 AND EXISTS(SELECT 1 FROM follows_tc))) ORDER BY recommendation_score DESC,follower_count DESC,u.username COLLATE NOCASE LIMIT 12").bind(viewer.id,viewer.id,viewer.id).all();
          pages=await env.TC.prepare("WITH followed_users AS (SELECT followed_id AS id FROM social_follows WHERE follower_id=?) SELECT p.handle AS username,p.display_name,p.profile_picture,p.verified,p.verification_type,p.is_tc_staff,'page' AS type,(SELECT COUNT(*) FROM social_page_follows f WHERE f.page_id=p.id) AS follower_count,(SELECT COUNT(DISTINCT pf.follower_id) FROM social_page_follows pf JOIN followed_users fu ON fu.id=pf.follower_id WHERE pf.page_id=p.id) AS recommendation_score FROM social_pages p WHERE p.status='active' AND NOT EXISTS(SELECT 1 FROM social_page_follows existing WHERE existing.follower_id=? AND existing.page_id=p.id) AND EXISTS(SELECT 1 FROM social_page_follows connection WHERE connection.page_id=p.id AND connection.follower_id IN (SELECT id FROM followed_users)) ORDER BY recommendation_score DESC,follower_count DESC,p.display_name COLLATE NOCASE LIMIT 12").bind(viewer.id,viewer.id).all();
          combined=[...(users.results||[]),...(pages.results||[])].sort((a,b)=>Number(b.recommendation_score)-Number(a.recommendation_score)||Number(b.follower_count)-Number(a.follower_count)||String(a.username).localeCompare(String(b.username))).slice(0,3);
        }
        return json({recommendations:combined.map(item=>({...item,profile_picture:publicPicture(item.profile_picture,item.username)}))});
      }catch(error){console.error("TC Social recommendations failed",String(error?.message||error));return json({error:"internal_error"},500)}
    }
    if(url.pathname.startsWith("/api/"))return notFound();
    return env.ASSETS.fetch(request);
  }
};
