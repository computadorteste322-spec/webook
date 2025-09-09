const express = require('express');
const axios = require('axios');
const crypto = require('crypto');
const app = express();

// Configurações
const FACEBOOK_PAGE_ACCESS_TOKEN = process.env.FACEBOOK_PAGE_ACCESS_TOKEN;
// Token que você vai colocar no campo "Verificar token" do Meta
const WEBHOOK_VERIFY_TOKEN = process.env.WEBHOOK_VERIFY_TOKEN || 'meu_token_seguro_123';

// Token e URL da sua plataforma (será configurado quando você enviar)
const PLATFORM_API_TOKEN = process.env.PLATFORM_API_TOKEN; // Seu token aqui
const PLATFORM_API_URL = process.env.PLATFORM_API_URL; // URL da sua plataforma

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true }));

// Middleware de logs
app.use((req, res, next) => {
    console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`);
    next();
});

// ============= VERIFICAÇÃO DA WEBHOOK =============
app.get('/webhook/instagram', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    
    console.log('🔐 Verificação de webhook recebida:');
    console.log(`Mode: ${mode}`);
    console.log(`Token recebido: ${token}`);
    console.log(`Token esperado: ${WEBHOOK_VERIFY_TOKEN}`);
    
    if (mode === 'subscribe' && token === WEBHOOK_VERIFY_TOKEN) {
        console.log('✅ Webhook verificada com sucesso!');
        res.status(200).send(challenge);
    } else {
        console.log('❌ Falha na verificação da webhook');
        res.status(403).send('Forbidden - Token inválido');
    }
});

// ============= RECEBER EVENTOS DO INSTAGRAM =============
app.post('/webhook/instagram', async (req, res) => {
    const body = req.body;
    
    console.log('📨 Evento recebido do Instagram:');
    console.log(JSON.stringify(body, null, 2));
    
    try {
        if (body.object === 'instagram') {
            // Processar cada entrada
            for (const entry of body.entry) {
                await processInstagramEntry(entry);
            }
        } else if (body.object === 'page') {
            // Processar eventos da página Facebook (que podem incluir Instagram)
            for (const entry of body.entry) {
                await processPageEntry(entry);
            }
        }
        
        res.status(200).send('EVENT_RECEIVED');
    } catch (error) {
        console.error('❌ Erro ao processar evento:', error);
        res.status(200).send('ERROR_BUT_OK'); // Retorna 200 para não reenviar
    }
});

// ============= PROCESSAR ENTRADAS DO INSTAGRAM =============
async function processInstagramEntry(entry) {
    const instagramId = entry.id;
    const time = entry.time;
    
    // Mensagens diretas
    if (entry.messaging) {
        for (const messagingEvent of entry.messaging) {
            await processInstagramMessage(messagingEvent, instagramId);
        }
    }
    
    // Comentários em posts
    if (entry.changes) {
        for (const change of entry.changes) {
            if (change.field === 'comments') {
                await processInstagramComment(change.value, instagramId);
            } else if (change.field === 'live_comments') {
                await processInstagramLiveComment(change.value, instagramId);
            }
        }
    }
}

async function processPageEntry(entry) {
    // Processar eventos da página que podem incluir Instagram
    if (entry.messaging) {
        for (const messagingEvent of entry.messaging) {
            // Verificar se é do Instagram
            if (messagingEvent.message && messagingEvent.message.is_echo !== true) {
                await processInstagramMessage(messagingEvent, entry.id);
            }
        }
    }
}

// ============= PROCESSAR MENSAGENS DIRETAS =============
async function processInstagramMessage(messagingEvent, instagramId) {
    try {
        const senderId = messagingEvent.sender?.id;
        const recipientId = messagingEvent.recipient?.id;
        const timestamp = messagingEvent.timestamp;
        const message = messagingEvent.message;
        
        if (!senderId || !message) return;
        
        // Ignorar mensagens echo (enviadas pela própria página)
        if (message.is_echo) return;
        
        console.log('💬 Processando mensagem Instagram:');
        console.log(`👤 De: ${senderId}`);
        console.log(`📝 Texto: ${message.text || 'Sem texto'}`);
        
        // Obter informações do usuário
        const userInfo = await getInstagramUserInfo(senderId);
        
        // Preparar dados para sua plataforma
        const messageData = {
            type: 'instagram_message',
            platform: 'instagram',
            source_id: senderId,
            recipient_id: recipientId,
            instagram_id: instagramId,
            message: {
                id: message.mid,
                text: message.text,
                timestamp: timestamp,
                attachments: message.attachments || []
            },
            user: userInfo,
            raw_data: messagingEvent
        };
        
        // Enviar para sua plataforma
        await sendToYourPlatform(messageData);
        
        // Opcional: Enviar resposta automática
        // await sendInstagramAutoReply(senderId, 'Recebemos sua mensagem! Logo um atendente responderá.');
        
    } catch (error) {
        console.error('❌ Erro ao processar mensagem:', error);
    }
}

// ============= PROCESSAR COMENTÁRIOS =============
async function processInstagramComment(commentData, instagramId) {
    try {
        console.log('💭 Processando comentário Instagram:', commentData);
        
        const commentInfo = {
            type: 'instagram_comment',
            platform: 'instagram',
            comment_id: commentData.id,
            post_id: commentData.media?.id,
            instagram_id: instagramId,
            user: {
                id: commentData.from?.id,
                username: commentData.from?.username
            },
            comment: {
                text: commentData.text,
                created_time: commentData.created_time,
                parent_id: commentData.parent_id // Para respostas
            },
            raw_data: commentData
        };
        
        await sendToYourPlatform(commentInfo);
        
    } catch (error) {
        console.error('❌ Erro ao processar comentário:', error);
    }
}

// ============= PROCESSAR COMENTÁRIOS AO VIVO =============
async function processInstagramLiveComment(liveCommentData, instagramId) {
    try {
        console.log('📺 Processando comentário ao vivo:', liveCommentData);
        
        const liveCommentInfo = {
            type: 'instagram_live_comment',
            platform: 'instagram',
            comment_id: liveCommentData.id,
            live_video_id: liveCommentData.media?.id,
            instagram_id: instagramId,
            user: {
                id: liveCommentData.from?.id,
                username: liveCommentData.from?.username
            },
            comment: {
                text: liveCommentData.text,
                created_time: liveCommentData.created_time
            },
            raw_data: liveCommentData
        };
        
        await sendToYourPlatform(liveCommentInfo);
        
    } catch (error) {
        console.error('❌ Erro ao processar comentário ao vivo:', error);
    }
}

// ============= OBTER INFORMAÇÕES DO USUÁRIO =============
async function getInstagramUserInfo(userId) {
    try {
        const response = await axios.get(`https://graph.facebook.com/v18.0/${userId}`, {
            params: {
                fields: 'id,username,name,profile_pic',
                access_token: FACEBOOK_PAGE_ACCESS_TOKEN
            }
        });
        
        return response.data;
    } catch (error) {
        console.error('❌ Erro ao obter info do usuário:', error.response?.data || error.message);
        return {
            id: userId,
            username: 'unknown',
            name: 'Usuário Desconhecido'
        };
    }
}

// ============= ENVIAR PARA SUA PLATAFORMA =============
async function sendToYourPlatform(data) {
    try {
        console.log('📤 Enviando para plataforma de atendimento...');
        console.log('Dados:', JSON.stringify(data, null, 2));
        
        if (!PLATFORM_API_URL || !PLATFORM_API_TOKEN) {
            console.log('⚠️ URL ou Token da plataforma não configurados');
            return;
        }
        
        const response = await axios.post(PLATFORM_API_URL, data, {
            headers: {
                'Authorization': `Bearer ${PLATFORM_API_TOKEN}`,
                'Content-Type': 'application/json',
                'User-Agent': 'Instagram-Webhook/1.0'
            },
            timeout: 10000 // 10 segundos timeout
        });
        
        console.log('✅ Enviado para plataforma com sucesso!');
        console.log('Response:', response.status, response.data);
        
    } catch (error) {
        console.error('❌ Erro ao enviar para plataforma:', {
            status: error.response?.status,
            data: error.response?.data,
            message: error.message
        });
        
        // Opcional: Implementar retry logic aqui
        throw error;
    }
}

// ============= ENVIAR RESPOSTA PELO INSTAGRAM =============
async function sendInstagramMessage(recipientId, messageText) {
    try {
        const response = await axios.post(
            `https://graph.facebook.com/v18.0/me/messages`,
            {
                recipient: { id: recipientId },
                message: { text: messageText }
            },
            {
                params: { access_token: FACEBOOK_PAGE_ACCESS_TOKEN },
                headers: { 'Content-Type': 'application/json' }
            }
        );
        
        console.log('✅ Mensagem enviada pelo Instagram');
        return response.data;
        
    } catch (error) {
        console.error('❌ Erro ao enviar mensagem Instagram:', error.response?.data);
        throw error;
    }
}

// ============= ENDPOINT PARA ENVIAR MENSAGENS (Para sua plataforma chamar) =============
app.post('/send-instagram-message', async (req, res) => {
    try {
        const { recipient_id, message } = req.body;
        
        // Verificar autenticação (opcional)
        const authHeader = req.headers.authorization;
        if (authHeader !== `Bearer ${PLATFORM_API_TOKEN}`) {
            return res.status(401).json({ error: 'Token inválido' });
        }
        
        const result = await sendInstagramMessage(recipient_id, message);
        res.json({ success: true, data: result });
        
    } catch (error) {
        res.status(500).json({ 
            success: false, 
            error: error.message 
        });
    }
});

// ============= ENDPOINTS DE TESTE =============
app.get('/test', (req, res) => {
    res.json({
        status: 'ok',
        timestamp: new Date().toISOString(),
        config: {
            platform_configured: !!(PLATFORM_API_URL && PLATFORM_API_TOKEN),
            facebook_token_configured: !!FACEBOOK_PAGE_ACCESS_TOKEN,
            webhook_token: WEBHOOK_VERIFY_TOKEN
        }
    });
});

app.post('/test-platform', async (req, res) => {
    try {
        const testData = {
            type: 'test',
            message: 'Teste de conexão da webhook Instagram',
            timestamp: new Date().toISOString()
        };
        
        await sendToYourPlatform(testData);
        res.json({ success: true, message: 'Teste enviado com sucesso' });
        
    } catch (error) {
        res.status(500).json({ 
            success: false, 
            error: error.message 
        });
    }
});

// ============= INICIAR SERVIDOR =============
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(`🚀 Webhook Instagram rodando na porta ${PORT}`);
    console.log(`📱 Webhook URL: http://localhost:${PORT}/webhook/instagram`);
    console.log(`🔧 Test URL: http://localhost:${PORT}/test`);
    console.log(`📤 Send Message URL: http://localhost:${PORT}/send-instagram-message`);
    
    // Verificar configurações
    console.log('\n📋 Status das configurações:');
    console.log(`✅ Facebook Token: ${FACEBOOK_PAGE_ACCESS_TOKEN ? 'Configurado' : '❌ Não configurado'}`);
    console.log(`✅ Platform URL: ${PLATFORM_API_URL ? 'Configurado' : '❌ Não configurado'}`);
    console.log(`✅ Platform Token: ${PLATFORM_API_TOKEN ? 'Configurado' : '❌ Não configurado'}`);
});

module.exports = app;